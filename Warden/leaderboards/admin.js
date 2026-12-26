'use strict';

const Discord = require('discord.js');
const { getIdentityBrandColor } = require('../../functions');
const { createUXPanelDocument } = require('../../ux/documents');
const { renderComponentsV2 } = require('../../ux/renderers/componentsV2');
const { buildOverflowMenu } = require('../../ux/components/primitives');
const { createPanelSessionRegistry } = require('../../ux/interactions/sessions');
const { createInteractionRouter, isActionInteraction } = require('../../ux/interactions/router');
const {
    acknowledgePanelInteraction,
    deferEphemeralReply,
    respondAfterAcknowledgement,
    sanitizeMessageEditOptions,
} = require('../../ux/interactions/acknowledgement');
const {
    buildModal,
    buildModalChannelSelectField,
    buildModalStringSelectField,
    getModalSelectedChannel,
    getRequiredModalSingleSelect,
} = require('../../ux/components/modalFields');
const settings = require('./settings');
const {
    assertUsableSubmissionChannel,
    SUBMISSION_CHANNEL_TYPES,
} = require('./submissionChannels');
const { isWebsiteSyncConfigured, requestWebsiteSync } = require('./websitePublisher');
const { reconcilePendingLeaderboardApprovals } = require('../../commands/Warden/leaderboards/staffApproval/reconciliation');

const SUBMISSION_OPTIONS = Object.freeze([
    { label: 'Open', value: 'open', description: 'Accept new submissions from all users.' },
    { label: 'Halted', value: 'halted', description: 'Reject all new submissions of this type.' },
]);
const DISPLAY_OPTIONS = Object.freeze([
    { label: 'On', value: 'on', description: 'Show these boards in /leaderboard and on the website.' },
    { label: 'Off', value: 'off', description: 'Hide these boards in /leaderboard and empty them on the website.' },
]);
const sessions = createPanelSessionRegistry({
    prefix: 'lB',
    label: 'Leaderboard Settings',
    maxEntries: 100,
});

function errorEmbed(message) {
    return new Discord.EmbedBuilder()
        .setColor('#f55142')
        .setTitle('Leaderboard Settings')
        .setDescription(String(message || 'The Leaderboard settings action failed.'));
}

function editButton(session, action) {
    return new Discord.ButtonBuilder()
        .setCustomId(session.build(action))
        .setLabel('Edit')
        .setStyle(Discord.ButtonStyle.Secondary);
}

function modeMenu(session, current) {
    return buildOverflowMenu({
        items: [
            current.mode === 'maintenance'
                ? { label: 'Open Mode', customId: session.build('setMode', 'open') }
                : { label: 'Maintenance Mode', customId: session.build('setMode', 'maintenance'), danger: true },
            { label: 'Refresh Approval Posts', customId: session.build('reconcilePosts') },
        ],
    });
}

function websiteMenu(session, current) {
    return buildOverflowMenu({
        items: [
            current.websitePublishingEnabled
                ? { label: 'Disable', customId: session.build('setWebsite', 'disabled'), danger: true }
                : { label: 'Enable', customId: session.build('setWebsite', 'enabled') },
            { label: 'Sync Website', customId: session.build('syncWebsite') },
        ],
    });
}

function submissionState(current, type) {
    const submissions = current[`${type}SubmissionMode`] === 'halted' ? '🔴 **Halted**' : '🟢 **Open**';
    const channelId = current[`${type}SubmissionChannelId`];
    const display = current[`${type}DisplayEnabled`] === false ? '🔴 **Off**' : '🟢 **On**';
    return `Submissions: ${submissions}\nDisplay: ${display}\nChannel: ${channelId ? `<#${channelId}>` : '**Not configured**'}`;
}

function formatUpdated(current, markSuccess = false) {
    if (!current.updatedAtMs) return undefined;
    const timestamp = `<t:${Math.floor(current.updatedAtMs / 1000)}:f>`;
    return `${markSuccess ? '✅ ' : ''}${timestamp}${current.updatedBy ? ` by <@${current.updatedBy}>` : ''}`;
}

function renderPanel(current, ownerUserId, { markSuccess = false } = {}) {
    const session = sessions.create({
        guildId: current.guildId,
        ownerUserId,
        state: { settings: current },
    });
    const updated = formatUpdated(current, markSuccess);
    const document = createUXPanelDocument({
        title: 'Leaderboard Settings',
        description: 'Configure Leaderboard availability and website publishing.',
        accentColor: getIdentityBrandColor(),
        ephemeral: true,
        fields: updated ? [{ name: 'Updated', value: updated }] : [],
        editorBlocks: [
            {
                kind: 'section',
                content: [
                    `### Mode\n${current.mode === 'maintenance' ? '🛠️ **Maintenance**' : '🟢 **Open**'}\n-# Maintenance pauses new submissions and Staff changes while keeping boards readable.`,
                ],
                accessory: modeMenu(session, current),
            },
            {
                kind: 'section',
                content: [
                    `### Website Publishing\n${current.websitePublishingEnabled ? '🟢 **Enabled**' : '🔴 **Disabled**'}\n-# Push approved public Leaderboard snapshots to the website plugin.`,
                ],
                accessory: websiteMenu(session, current),
            },
            { kind: 'separator', divider: true, spacing: 'Large' },
            {
                kind: 'text',
                content: '## Submissions\nConfigure availability and the public destination for each Leaderboard submission type.',
            },
            {
                kind: 'section',
                content: [
                    `### Speedrun\n${submissionState(current, 'speedrun')}\n-# Completed \`/speedrun\` submissions are published in this channel.`,
                ],
                accessory: editButton(session, 'editSpeedrunSubmissions'),
            },
            {
                kind: 'section',
                content: [
                    `### Ace\n${submissionState(current, 'ace')}\n-# Completed \`/ace\` submissions are published in this channel; calculations remain available.`,
                ],
                accessory: editButton(session, 'editAceSubmissions'),
            },
        ],
    });
    return sanitizeMessageEditOptions(renderComponentsV2(document).payload);
}

function showSubmissionModal(interaction, state, type) {
    const current = state.settings;
    const isSpeedrun = type === 'speedrun';
    const label = isSpeedrun ? 'Speedrun' : 'Ace';
    const modeKey = `${type}SubmissionMode`;
    const channelKey = `${type}SubmissionChannelId`;
    const displayKey = `${type}DisplayEnabled`;
    const customId = state.panelSession.buildForm(
        isSpeedrun ? 'saveSpeedrunSubmissions' : 'saveAceSubmissions',
        [],
        { revision: current.settingsRevision },
        interaction.customId,
    );
    return interaction.showModal(buildModal(
        customId,
        `${label} Submissions`,
        buildModalStringSelectField({
            label: `${label} Submissions`,
            description: isSpeedrun
                ? 'Controls all new /speedrun submissions.'
                : 'Controls new /ace submissions; score calculation remains available.',
            customId: modeKey,
            placeholder: `Choose ${label} availability...`,
            options: SUBMISSION_OPTIONS,
            selectedValues: [current[modeKey]],
        }),
        buildModalStringSelectField({
            label: 'Display',
            description: `Controls whether ${label} boards are shown in /leaderboard and on the website.`,
            customId: displayKey,
            placeholder: `Choose ${label} display...`,
            options: DISPLAY_OPTIONS,
            selectedValues: [current[displayKey] === false ? 'off' : 'on'],
        }),
        buildModalChannelSelectField({
            label: 'Submission Channel',
            description: `Posts completed ${label} submission embeds in this channel.`,
            customId: channelKey,
            placeholder: `Choose the ${label} submission channel...`,
            selectedChannelId: current[channelKey],
            channelTypes: SUBMISSION_CHANNEL_TYPES,
        }),
    ));
}

function showSpeedrunSubmissionsModal(interaction, _parts, state) {
    return showSubmissionModal(interaction, state, 'speedrun');
}

function showAceSubmissionsModal(interaction, _parts, state) {
    return showSubmissionModal(interaction, state, 'ace');
}

async function replacePanel(interaction, current, state) {
    state.panelSession.dispose();
    return interaction.editReply(renderPanel(current, interaction.user.id, { markSuccess: true }));
}

async function setMode(interaction, [mode], state) {
    await interaction.deferUpdate();
    const current = await settings.update(interaction.guildId, { mode }, state.settings.settingsRevision, interaction.user.id);
    return replacePanel(interaction, current, state);
}

async function setWebsite(interaction, [publishing], state) {
    await interaction.deferUpdate();
    const current = await settings.update(
        interaction.guildId,
        { websitePublishingEnabled: publishing === 'enabled' },
        state.settings.settingsRevision,
        interaction.user.id,
    );
    return replacePanel(interaction, current, state);
}

async function publishDisplayChange(guildId, label, displayEnabled) {
    const saved = `${label} boards are now ${displayEnabled ? 'shown' : 'hidden'} in \`/leaderboard\``;
    try {
        if (!isWebsiteSyncConfigured()) return `✅ ${saved}. The website is not connected, so nothing was sent to it.`;
        const result = await requestWebsiteSync(guildId, { full: true }, { reason: 'display changed' });
        if (result.skipped === 'disabled') {
            return `⚠️ ${saved}, but the website still shows its old boards because Website Publishing is disabled. Enable it, then use Sync Website.`;
        }
        if (result.skipped === 'blocked') {
            return `⚠️ ${saved}, but website updates stopped after an earlier error. Use Sync Website to try again.`;
        }
        if (result.skipped) return `⚠️ ${saved}, but the website update is still pending (${result.skipped}).`;
        return `✅ ${saved}, and the website was updated.`;
    }
    catch (error) {
        return `⚠️ ${saved}, but the website could not be updated: ${error.message} Use Sync Website to try again.`;
    }
}

async function saveSubmissionSettings(interaction, state, type) {
    const label = type === 'speedrun' ? 'Speedrun' : 'Ace';
    const modeKey = `${type}SubmissionMode`;
    const channelKey = `${type}SubmissionChannelId`;
    const displayKey = `${type}DisplayEnabled`;
    const submissionMode = getRequiredModalSingleSelect(
        interaction, modeKey, SUBMISSION_OPTIONS, `${label} submission setting`,
    );
    const displayEnabled = getRequiredModalSingleSelect(
        interaction, displayKey, DISPLAY_OPTIONS, `${label} display setting`,
    ) === 'on';
    const channel = getModalSelectedChannel(interaction, channelKey);
    assertUsableSubmissionChannel(channel, {
        guildId: interaction.guildId,
        botMember: interaction.guild?.members?.me,
        label,
    });
    const current = await settings.update(
        interaction.guildId,
        { [modeKey]: submissionMode, [channelKey]: channel.id, [displayKey]: displayEnabled },
        state.baseline.revision,
        interaction.user.id,
    );
    const displayChanged = displayEnabled !== (state.settings[displayKey] !== false);
    const websiteUpdate = displayChanged
        ? publishDisplayChange(interaction.guildId, label, displayEnabled)
        : undefined;
    await replacePanel(interaction, current, state);
    if (!displayChanged) return undefined;
    return interaction.followUp({ content: await websiteUpdate, flags: Discord.MessageFlags.Ephemeral });
}

function saveSpeedrunSubmissions(interaction, _parts, state) {
    return saveSubmissionSettings(interaction, state, 'speedrun');
}

function saveAceSubmissions(interaction, _parts, state) {
    return saveSubmissionSettings(interaction, state, 'ace');
}

async function syncWebsite(interaction) {
    await interaction.deferUpdate();
    const result = await requestWebsiteSync(interaction.guildId, { full: true }, { reason: 'manual' });
    if (result.skipped) {
        const message = result.skipped === 'disabled'
            ? 'Website publishing is disabled. Enable it first to sync.'
            : `Website sync was deferred (${result.skipped}).`;
        return interaction.followUp({
            content: message,
            flags: Discord.MessageFlags.Ephemeral,
        });
    }
    return interaction.followUp({
        content: `✅ Website Leaderboards synced (revision ${result.snapshot.revision}).`,
        flags: Discord.MessageFlags.Ephemeral,
    });
}

async function reconcilePosts(interaction) {
    await interaction.deferUpdate();
    const result = await reconcilePendingLeaderboardApprovals(interaction.guild, { reason: 'manual' });
    return interaction.followUp({
        content: `✅ Approval-post refresh completed${result.reconciled ? ` (${result.reconciled} pending post${result.reconciled === 1 ? '' : 's'})` : ''}.`,
        flags: Discord.MessageFlags.Ephemeral,
    });
}

async function respondError(interaction, message, acknowledgement) {
    return respondAfterAcknowledgement(interaction, acknowledgement, {
        embeds: [errorEmbed(message)],
    }, { followUp: true });
}

const router = createInteractionRouter({
    parse: sessions.parse,
    componentActions: {
        setMode,
        setWebsite,
        editSpeedrunSubmissions: showSpeedrunSubmissionsModal,
        editAceSubmissions: showAceSubmissionsModal,
        syncWebsite,
        reconcilePosts,
    },
    modalActions: { saveSpeedrunSubmissions, saveAceSubmissions },
    authorize: async ({ interaction, parsed }) => {
        if (String(interaction.user?.id) !== String(parsed.ownerUserId)) {
            await interaction.reply({ embeds: [errorEmbed('This panel belongs to another administrator.')], flags: Discord.MessageFlags.Ephemeral });
            return false;
        }
        if (String(interaction.guildId) !== String(parsed.guildId)) {
            await interaction.reply({ embeds: [errorEmbed('This panel belongs to another server.')], flags: Discord.MessageFlags.Ephemeral });
            return false;
        }
        return true;
    },
    acknowledgeModal: ({ interaction, parsed }) => acknowledgePanelInteraction(interaction, {
        sourceCustomId: parsed.state.sourceCustomId,
        panelSession: parsed.state.panelSession,
        formGeneration: parsed.state.formGeneration,
    }),
    onExpired: ({ interaction }) => interaction.reply({
        embeds: [errorEmbed('This panel expired. Run `/leaderboard-settings` again.')],
        flags: Discord.MessageFlags.Ephemeral,
    }),
    onComponentError: ({ interaction, error }) => respondError(interaction, error.message),
    onModalError: ({ interaction, error }) => respondError(interaction, error.message),
});

async function execute(interaction) {
    await deferEphemeralReply(interaction);
    try {
        const current = await settings.get(interaction.guildId);
        return interaction.editReply(renderPanel(current, interaction.user.id));
    }
    catch (error) {
        return interaction.editReply({ embeds: [errorEmbed(error.message)] });
    }
}

function handleInteraction(interaction) {
    if (isActionInteraction(interaction)) return router.handleComponent(interaction);
    if (interaction.isModalSubmit?.()) return router.handleModal(interaction);
    return false;
}

module.exports = { execute, handleInteraction, renderPanel };
