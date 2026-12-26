'use strict';

const { createConsoleReporter } = require('../consoleReporting');

const ALERT_DESCRIPTION_LIMIT = 4096;
const WARNING_INTERVAL_MS = 60_000;
const TRANSIENT_TRANSPORT_CODES = new Set([
    'ECONNRESET',
    'ETIMEDOUT',
    'EAI_AGAIN',
    'ENOTFOUND',
    'UND_ERR_CONNECT_TIMEOUT',
    'UND_ERR_SOCKET',
]);
const installedTargets = new WeakMap();
const defaultReporter = createConsoleReporter('Warden').forSubsystem('Process Errors');

function describeError(error, origin) {
    let detail;
    try {
        const stack = error instanceof Error ? error.stack : undefined;
        detail = typeof stack === 'string' ? stack : String(error);
    } catch {
        detail = 'Unknown process error';
    }
    const description = `${origin ? `${origin}: ` : ''}${detail}`;
    if (description.length <= ALERT_DESCRIPTION_LIMIT) return description;
    return `${description.slice(0, ALERT_DESCRIPTION_LIMIT - 1)}…`;
}

function readHost(error) {
    if (error === null || typeof error !== 'object') return undefined;
    for (const key of ['host', 'hostname', 'address']) {
        let value;
        try {
            value = error[key];
        } catch {
            continue;
        }
        if (typeof value !== 'string') continue;
        const host = value.trim().toLowerCase();
        if (host === 'discord.com' || host === 'discord.com:443') return 'discord.com';
    }
    return undefined;
}

function discordTransportCode(error) {
    const seen = new Set();
    const pending = [error];

    while (pending.length > 0) {
        const current = pending.pop();
        if (current === null || (typeof current !== 'object' && typeof current !== 'function')) continue;
        if (seen.has(current)) continue;
        seen.add(current);

        let code;
        let cause;
        let message;
        let name;
        try {
            ({ code, cause, message, name } = current);
        } catch {
            continue;
        }
        const discordTimeout = code === 'UND_ERR_CONNECT_TIMEOUT' && name === 'ConnectTimeoutError'
            && typeof message === 'string'
            && /^Connect Timeout Error \(attempted address: discord\.com:443, timeout: \d+ms\)$/u.test(message);
        if (TRANSIENT_TRANSPORT_CODES.has(code) && (discordTimeout || readHost(current) === 'discord.com')) return code;
        if (cause !== undefined) pending.push(cause);
    }
    return undefined;
}

function reportSuppressed(reporter, code, now, state) {
    const timestamp = now();
    if (state.lastWarningAt !== undefined && timestamp - state.lastWarningAt < WARNING_INTERVAL_MS) {
        state.suppressedCount += 1;
        return;
    }
    const suppressed = state.suppressedCount;
    state.suppressedCount = 0;
    state.lastWarningAt = timestamp;
    const suffix = suppressed > 0 ? ` (${suppressed} similar incidents suppressed)` : '';
    reporter.warn(`Suppressed transient Discord transport error${suffix}`, undefined, {
        code,
        suppressedCount: suppressed,
    });
}

function reportError(reporter, action, error, data) {
    try {
        reporter.error(action, error, data);
    } catch {
        return;
    }
}

function installProcessErrorHandlers({
    sendFatalAlert,
    reporter = defaultReporter,
    processTarget = process,
    now = Date.now,
} = {}) {
    if (processTarget === null || (typeof processTarget !== 'object' && typeof processTarget !== 'function')) {
        throw new TypeError('Process error handlers require a process target.');
    }
    if (typeof sendFatalAlert !== 'function') {
        throw new TypeError('Process error handlers require sendFatalAlert.');
    }
    if (typeof processTarget.on !== 'function') {
        throw new TypeError('Process error target must support event listeners.');
    }
    if (installedTargets.has(processTarget)) return installedTargets.get(processTarget);

    const state = { lastWarningAt: undefined, suppressedCount: 0 };
    const handler = (error, origin) => {
        const code = origin === 'unhandledRejection' ? discordTransportCode(error) : undefined;
        if (code) {
            reportSuppressed(reporter, code, now, state);
            return;
        }

        reportError(reporter, 'Fatal process error', error, { origin });
        const description = describeError(error, origin);
        let delivery;
        try {
            delivery = sendFatalAlert(description);
        } catch (deliveryError) {
            reportError(reporter, 'Failed to send fatal process alert', deliveryError, { origin });
            return;
        }
        Promise.resolve(delivery).catch((deliveryError) => {
            reportError(reporter, 'Failed to send fatal process alert', deliveryError, { origin });
        });
    };
    processTarget.on('uncaughtException', handler);
    installedTargets.set(processTarget, handler);
    return handler;
}

module.exports = { installProcessErrorHandlers };
