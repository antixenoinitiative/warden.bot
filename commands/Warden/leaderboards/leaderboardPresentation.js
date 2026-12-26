'use strict';

const Discord = require('discord.js');
const { getIdentityBrandColor } = require('../../../functions');
const { createUXPanelDocument } = require('../../../ux/documents');
const { renderComponentsV2 } = require('../../../ux/renderers/componentsV2');
const { sanitizeMessageEditOptions } = require('../../../ux/interactions/acknowledgement');

const BUTTON_URL_LIMIT = 512;
const ACE_SHIP_NAMES = Object.freeze({
    challenger: 'Alliance Challenger',
    chieftain: 'Alliance Chieftain',
    fdl: 'Fer-de-Lance',
    kraitmk2: 'Krait Mk II',
});

function capitalizeFirstLetter(value) {
    const text = String(value ?? '');
    return text.charAt(0).toUpperCase() + text.slice(1);
}

function formatDuration(totalSeconds, milliseconds) {
    const total = Number(totalSeconds) || 0;
    const hours = Math.floor(total / 3600);
    const minutes = Math.floor((total % 3600) / 60);
    const fraction = milliseconds === undefined || milliseconds === null
        ? ''
        : `.${String(milliseconds).padStart(3, '0')}`;
    return `${hours > 0 ? `${hours}h ` : ''}${minutes}m ${String(total % 60).padStart(2, '0')}${fraction}s`;
}

function formatSubmissionDate(value) {
    const seconds = Math.floor(Number(value) / 1000);
    return seconds > 0 ? `<t:${seconds}:D>` : 'Unknown';
}

function isButtonUrl(value) {
    const link = String(value);
    if (link.length > BUTTON_URL_LIMIT || /[\s<>"\\^`{|}]/u.test(link)) return false;
    try {
        const { protocol, hostname, username, password } = new URL(link);
        return /^https?:$/u.test(protocol)
            && /^(?:[a-z0-9-]+\.)+[a-z][a-z0-9-]*[a-z0-9]$/iu.test(hostname)
            && !username && !password;
    }
    catch {
        return false;
    }
}

function buildPlacement({ label, link, summary, details }, index, linkButtons) {
    const lines = details.map(([label, value]) => `**${label}:** ${value ?? '-'}`);
    const blocks = [];
    if (linkButtons && isButtonUrl(link)) {
        const button = new Discord.ButtonBuilder()
            .setStyle(Discord.ButtonStyle.Link)
            .setLabel('Watch video')
            .setURL(String(link));
        blocks.push({ kind: 'actions', rows: [new Discord.ActionRowBuilder().addComponents(button)] });
    }
    else if (link) lines.push(`**Link:** ${String(link).slice(0, 100)}`);
    return {
        label,
        description: summary,
        expanded: index === 0,
        blocks: [{ kind: 'text', content: lines.join('\n') }, ...blocks],
    };
}

function pilotLabel(name, index) {
    return `${index === 0 ? '🥇 ' : ''}#${index + 1} ${name ?? 'Unknown'}`;
}

function renderBoard({ title, description, placements, startIndex = 0, actions = [], linkButtons = true }) {
    const document = createUXPanelDocument({
        title,
        description,
        accentColor: getIdentityBrandColor(),
        editorBlocks: placements.length > 0
            ? [{ kind: 'collapsible', items: placements.map((placement, index) => buildPlacement(placement, startIndex + index, linkButtons)) }]
            : [],
        actions,
        ephemeral: false,
    });
    return sanitizeMessageEditOptions(renderComponentsV2(document).payload);
}

async function editWithBoard(interaction, render) {
    try {
        return await interaction.editReply(render());
    }
    catch (error) {
        if (error?.code !== Discord.RESTJSONErrorCodes.InvalidFormBodyOrContentType) throw error;
        return interaction.editReply(render({ linkButtons: false }));
    }
}

function speedrunDetails(entry, time) {
    return [
        ['Time', time],
        ['Ship', entry.ship],
        ['Submitted', formatSubmissionDate(entry.date)],
    ];
}

function renderSpeedrunBoard(entries, variant, shipClass, { linkButtons } = {}) {
    return renderBoard({
        linkButtons,
        title: `Speedrun: ${capitalizeFirstLetter(shipClass)} ${capitalizeFirstLetter(variant)}`,
        description: `The fastest approved ${capitalizeFirstLetter(variant)} kills in a ${String(shipClass).toLowerCase()} ship. Every pilot is listed with their best time.`,
        placements: entries.map((entry, index) => {
            const time = formatDuration(entry.time, entry.milliseconds);
            return {
                label: pilotLabel(entry.name, index),
                link: entry.link,
                summary: `${time} · ${entry.ship ?? 'Unknown ship'}`,
                details: speedrunDetails(entry, time),
            };
        }),
    });
}

function renderPersonalSpeedruns(entries, variant, shipClass, { startIndex = 0, actions, linkButtons } = {}) {
    const division = `${capitalizeFirstLetter(shipClass)} ${capitalizeFirstLetter(variant)}`;
    return renderBoard({
        linkButtons,
        startIndex,
        actions,
        title: `Your Speedruns: ${division}`,
        description: entries.length > 0
            ? 'All of your approved runs in this division, fastest first.'
            : 'You have no approved speedrun submissions in this division.',
        placements: entries.map((entry, index) => {
            const time = formatDuration(entry.time, entry.milliseconds);
            return {
                label: `#${startIndex + index + 1} ${time}`,
                link: entry.link,
                summary: entry.ship ?? 'Unknown ship',
                details: speedrunDetails(entry, time),
            };
        }),
    });
}

function renderAceBoard(entries, shipType, { linkButtons } = {}) {
    return renderBoard({
        linkButtons,
        title: `Ace: ${ACE_SHIP_NAMES[String(shipType).toLowerCase()] ?? shipType}`,
        description: 'For those who go beyond. This rank is a true test of a pilot’s abilities, based on a composite score of *ammo usage*, *total damage taken*, and *time taken*. Defeat a Medusa in this ship with any combination of Gauss cannons. Learn more about this rank in the #rank-requirements channel.',
        placements: entries.map((entry, index) => ({
            label: pilotLabel(entry.name, index),
            link: entry.link,
            summary: `Score ${entry.score ?? '-'} · ${formatDuration(entry.timetaken)}`,
            details: [
                ['Score', entry.score],
                ['Time', formatDuration(entry.timetaken)],
                ['Small Gauss', `${entry.sgauss ?? 0} (${entry.sgaussfired ?? 0} shots fired)`],
                ['Medium Gauss', `${entry.mgauss ?? 0} (${entry.mgaussfired ?? 0} shots fired)`],
                ['Hull lost', `${entry.percenthulllost ?? 0}%`],
                ['Submitted', formatSubmissionDate(entry.date)],
            ],
        })),
    });
}

module.exports = { editWithBoard, renderAceBoard, renderPersonalSpeedruns, renderSpeedrunBoard };
