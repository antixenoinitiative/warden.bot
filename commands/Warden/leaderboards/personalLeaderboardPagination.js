'use strict';

const Discord = require('discord.js');
const { createPanelSessionRegistry } = require('../../../ux/interactions/sessions');
const { createInteractionRouter, isActionInteraction } = require('../../../ux/interactions/router');
const { listUserSpeedruns } = require('../../../Warden/db/leaderboards/repository');
const { createConsoleReporter } = require('../../../logging/consoleReporting');
const { editWithBoard, renderPersonalSpeedruns } = require('./leaderboardPresentation');

const PAGE_SIZE = 10;
const report = createConsoleReporter('Leaderboard').forSubsystem('Commands');
const sessions = createPanelSessionRegistry({
    prefix: 'lH',
    label: 'Personal Leaderboard history',
    ttlMs: 15 * 60 * 1000,
    maxEntries: 100,
});

function buildPageRow(session, page, pageCount) {
    const button = (label, target, disabled) => new Discord.ButtonBuilder()
        .setCustomId(session.buildState('page', [], { page: target }))
        .setLabel(label)
        .setStyle(Discord.ButtonStyle.Secondary)
        .setDisabled(disabled);
    return new Discord.ActionRowBuilder().addComponents(
        button('Previous', page - 1, page === 0),
        button(`Page ${page + 1}/${pageCount}`, page, true),
        button('Next', page + 1, page === pageCount - 1),
    );
}

async function sendPage(interaction, { guildId, ownerUserId, variant, shipClass, page = 0, session }) {
    const entries = await listUserSpeedruns(ownerUserId, variant, shipClass);
    const pageCount = Math.max(1, Math.ceil(entries.length / PAGE_SIZE));
    const pageIndex = Math.max(0, Math.min(Number(page) || 0, pageCount - 1));
    const startIndex = pageIndex * PAGE_SIZE;
    const activeSession = pageCount > 1
        ? session ?? sessions.create({ guildId, ownerUserId, state: { variant, shipClass } })
        : undefined;
    const actions = activeSession ? [buildPageRow(activeSession, pageIndex, pageCount)] : [];
    return editWithBoard(interaction, (options) => renderPersonalSpeedruns(
        entries.slice(startIndex, startIndex + PAGE_SIZE), variant, shipClass, { ...options, startIndex, actions },
    ));
}

function showPersonalSpeedruns(interaction, { variant, shipClass }) {
    return sendPage(interaction, {
        guildId: interaction.guildId,
        ownerUserId: interaction.user.id,
        variant: String(variant),
        shipClass: String(shipClass),
    });
}

async function showPage(interaction, _parts, state) {
    await interaction.deferUpdate();
    return sendPage(interaction, { ...state, session: state.panelSession });
}

async function privateResponse(interaction, content) {
    const payload = { content, flags: Discord.MessageFlags.Ephemeral };
    if (interaction.deferred || interaction.replied) return interaction.followUp(payload);
    return interaction.reply(payload);
}

const router = createInteractionRouter({
    parse: sessions.parse,
    componentActions: { page: showPage },
    authorize: async ({ interaction, parsed }) => {
        if (String(interaction.user?.id) !== String(parsed.ownerUserId)) {
            await privateResponse(interaction, 'This private Leaderboard history belongs to another user.');
            return false;
        }
        if (String(interaction.guildId) !== String(parsed.guildId)) {
            await privateResponse(interaction, 'This private Leaderboard history belongs to another server.');
            return false;
        }
        return true;
    },
    onExpired: ({ interaction }) => privateResponse(
        interaction, 'This private Leaderboard history expired. Run `/leaderboard speedrun` again.',
    ),
    onComponentError: async ({ interaction, error }) => {
        report.error('Personal history page refresh failed', error);
        return privateResponse(interaction, 'Unable to load that Leaderboard page right now. Please try again later.');
    },
    onModalError: async ({ interaction }) => privateResponse(interaction, 'That action is not available.'),
});

function handleInteraction(interaction) {
    if (!isActionInteraction(interaction)) return false;
    return router.handleComponent(interaction);
}

module.exports = {
    handleInteraction,
    showPersonalSpeedruns,
};
