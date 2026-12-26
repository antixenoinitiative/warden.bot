'use strict';

const Discord = require('discord.js');
const {
    botIdent,
    getCommunityEmbedAuthor,
    getIdentityBrandColor,
} = require('../../functions');
const { createUXPanelDocument } = require('../../ux/documents');
const { renderComponentsV2 } = require('../../ux/renderers/componentsV2');
const { sanitizeMessageEditOptions } = require('../../ux/interactions/acknowledgement');

// 4000 is the hard limit, closed sections count too
const PANEL_TEXT_LIMIT = 3600;

const HELP_PROFILES = Object.freeze({
    Warden: Object.freeze({
        communityName: 'Anti-Xeno Initiative',
        welcomeThumbnailUrl: 'https://antixenoinitiative.com/wp-content/uploads/2024/09/cropped-AXI_Logo_New2.png',
        welcome: `An Elite Dangerous community dedicated to protecting humanity from the Thargoid threat.

**New to Anti-Xeno (AX) combat?** Open the steps below to get going!`,
        links: Object.freeze([
            Object.freeze({ label: 'AX Academy', url: 'https://www.youtube.com/watch?v=70xUm6Jh5eg', emoji: '🎬' }),
            Object.freeze({ label: 'Builds', url: 'https://wiki.antixenoinitiative.com/en/builds', emoji: '🚀' }),
            Object.freeze({ label: 'Wiki', url: 'https://wiki.antixenoinitiative.com/', emoji: '📖' }),
            Object.freeze({ label: 'Website', url: 'https://antixenoinitiative.com/', emoji: '🏠' }),
        ]),
        guide: Object.freeze({
            title: 'AX Quickstart',
            description: 'Reference <#1054189571614711909> for details on our community.',
            steps: Object.freeze([
                Object.freeze({
                    label: '1. Learn the basics',
                    description: 'Your first steps into AX combat',
                    expanded: true,
                    content: 'Watch the **AX Academy** video, or use {academy} to jump to a specific topic.\nThe [AXI Wiki](https://wiki.antixenoinitiative.com/) has written guides from your first Cyclops up to Hydras. Search it with {wiki}.',
                }),
                Object.freeze({
                    label: '2. Get your ship ready',
                    description: 'Recommended builds and engineering',
                    content: 'Pick a ship from our [recommended builds](https://wiki.antixenoinitiative.com/en/builds), also available with {builds}.\nNot sure about your build? Ask in our training channels before you spend your credits and materials.',
                }),
                Object.freeze({
                    label: '3. Find Thargoids',
                    description: 'Where to go hunting',
                    content: 'Look for **Non-Human Signal Sources** in the Pleiades, Coalsack and Witch Head Nebulae. Asterope in the Pleiades is a reliable place to start.\nSee {findingthargoids} for more locations.',
                }),
                Object.freeze({
                    label: '4. Join the Private Group',
                    description: 'Private group and squadron',
                    content: 'Read our <#410089988852547614>.\nJoin the in-game **Anti-Xeno Initiative** private group with {pg}. Requests are approved automatically.\nLater on, you can also join our squadron: {squadron}',
                }),
                Object.freeze({
                    label: '5. Earn your Ranks',
                    description: 'Optional challenges, solo or in a wing',
                    content: 'Track and Display your AX progression with some shiny Medals! Learn how they work with {ranks}, or see [all ranks and their requirements](https://antixenoinitiative.com/ranks/).',
                }),
            ]),
        }),
        commandsDescription: 'Please try out commands in <#426833664362414082>.',
        excludedCommandNames: Object.freeze([]),
        categories: Object.freeze([
            Object.freeze({
                id: 'community',
                title: 'Community',
                commandCategories: Object.freeze([]),
                commandNames: Object.freeze(['pg', 'website', 'rtfm', 'squadron']),
                recommendedRoutes: Object.freeze(['pg', 'squadron']),
            }),
            Object.freeze({
                id: 'knowledge',
                title: 'Knowledgebase',
                commandCategories: Object.freeze(['ax-info', 'interceptorcards', 'wiki']),
                commandNames: Object.freeze(['matfarm']),
                recommendedRoutes: Object.freeze(['academy', 'builds', 'findingthargoids', 'wiki', 'graphic']),
            }),
            Object.freeze({
                id: 'tools',
                title: 'Tools',
                commandCategories: Object.freeze(['common', 'math']),
                commandNames: Object.freeze(['invite']),
                recommendedRoutes: Object.freeze(['mttot', 'edsy', 'wtfamhp']),
            }),
            Object.freeze({
                id: 'ranks',
                title: 'Ranks & Medals',
                commandCategories: Object.freeze(['info', 'leaderboards']),
                commandNames: Object.freeze([]),
                recommendedRoutes: Object.freeze(['ranks', 'rankrequirements', 'ranksubmissions', 'leaderboard']),
                rootCommandNames: Object.freeze(['leaderboard']),
            }),
            Object.freeze({
                id: 'fun',
                title: 'Fun',
                commandCategories: Object.freeze(['fun']),
                commandNames: Object.freeze([]),
                recommendedRoutes: Object.freeze(['8ball', 'd20', 'dadjoke']),
            }),
        ]),
    }),
    GuardianAI: Object.freeze({
        communityName: 'Xeno Strike Force',
        welcome: 'We are an Elite: Dangerous community focused on cooperative wing-activities against Thargoids.',
        commandsDescription: 'Please try out commands in <#1173411628465799239>.',
        excludedCommandNames: Object.freeze([
            'experience',
            'listrole',
            'opord',
            'pg',
            'requestpromotion',
        ]),
        categories: Object.freeze([
            Object.freeze({
                id: 'community',
                title: 'Community',
                commandCategories: Object.freeze([]),
                commandNames: Object.freeze(['website', 'pgo', 'mumble', 'uniform']),
                recommendedRoutes: Object.freeze(['website', 'pgo', 'mumble']),
            }),
            Object.freeze({
                id: 'knowledge',
                title: 'Knowledgebase',
                commandCategories: Object.freeze(['ax-info', 'interceptorcards', 'wiki']),
                commandNames: Object.freeze(['matfarm']),
                recommendedRoutes: Object.freeze(['academy', 'builds', 'findingthargoids', 'wiki', 'graphic']),
            }),
            Object.freeze({
                id: 'tools',
                title: 'Tools',
                commandCategories: Object.freeze(['common', 'math']),
                commandNames: Object.freeze([]),
                recommendedRoutes: Object.freeze(['mttot', 'edsy', 'wtfamhp']),
            }),
            Object.freeze({
                id: 'ranks',
                title: 'Ranks & Medals',
                commandCategories: Object.freeze(['wingChallenges']),
                commandNames: Object.freeze(['promotion']),
                recommendedRoutes: Object.freeze(['promotion information', 'agentsaboteur', 'maelstromdiver']),
            }),
        ]),
    }),
});

function getHelpProfile() {
    const activeBot = botIdent().activeBot;
    const profile = HELP_PROFILES[activeBot?.botName];
    if (!profile || profile.communityName !== activeBot?.communityName) {
        throw new Error('Help is not configured for this bot and community identity.');
    }
    return profile;
}

function collectionValues(collection) {
    if (collection && typeof collection.values === 'function') return [...collection.values()];
    return Array.isArray(collection) ? collection : [];
}

function commandHasPermissionOverride(permissionOverrides, commandId) {
    const permissions = permissionOverrides?.get?.(commandId);
    return Array.isArray(permissions) && permissions.length > 0;
}

function commandRoutes(command, { includeRoot = false } = {}) {
    const routes = [];
    const options = Array.isArray(command.options) ? command.options : [];
    const subcommandType = Discord.ApplicationCommandOptionType.Subcommand;
    const groupType = Discord.ApplicationCommandOptionType.SubcommandGroup;
    const hasSubcommands = options.some((option) => option.type === subcommandType || option.type === groupType);

    if (!hasSubcommands) {
        return [{
            commandId: command.id,
            commandName: command.name,
            description: command.description,
            route: command.name,
        }];
    }

    if (includeRoot) {
        routes.push({
            commandName: command.name,
            description: command.description,
            route: command.name,
        });
    }
    for (const option of options) {
        if (option.type === subcommandType) {
            routes.push({
                commandId: command.id,
                commandName: command.name,
                description: option.description,
                route: `${command.name} ${option.name}`,
            });
        }
        if (option.type === groupType) {
            for (const subcommand of option.options ?? []) {
                if (subcommand.type !== subcommandType) continue;
                routes.push({
                    commandId: command.id,
                    commandName: command.name,
                    description: subcommand.description,
                    route: `${command.name} ${option.name} ${subcommand.name}`,
                });
            }
        }
    }
    return routes;
}

function sortCategoryRoutes(routes, recommendedRoutes) {
    const pinnedOrder = new Map(recommendedRoutes.map((route, index) => [route, index]));
    return [...routes].sort((left, right) => {
        const leftIndex = pinnedOrder.get(left.route);
        const rightIndex = pinnedOrder.get(right.route);
        if (leftIndex !== undefined || rightIndex !== undefined) {
            if (leftIndex === undefined) return 1;
            if (rightIndex === undefined) return -1;
            return leftIndex - rightIndex;
        }
        return left.route.localeCompare(right.route);
    });
}

async function loadPublicCommandCatalog(interaction, profile) {
    if (!interaction.guild?.commands || !interaction.client?.commands) {
        throw new Error('Help requires a server command context.');
    }
    const [registeredCommands, permissionOverrides] = await Promise.all([
        interaction.guild.commands.fetch(),
        interaction.guild.commands.permissions.fetch(),
    ]);
    const categoryByCommandCategory = new Map();
    const categoryByCommandName = new Map();
    const excludedCommandNames = new Set(profile.excludedCommandNames ?? []);
    for (const category of profile.categories) {
        for (const commandCategory of category.commandCategories) {
            if (categoryByCommandCategory.has(commandCategory)) {
                throw new Error(`Help command category ${commandCategory} is assigned more than once.`);
            }
            categoryByCommandCategory.set(commandCategory, category.id);
        }
        for (const commandName of category.commandNames) {
            if (categoryByCommandName.has(commandName)) {
                throw new Error(`Help command ${commandName} is assigned more than once.`);
            }
            categoryByCommandName.set(commandName, category.id);
        }
    }

    const routes = [];
    for (const command of collectionValues(registeredCommands)) {
        if (
            command.type !== undefined
            && command.type !== Discord.ApplicationCommandType.ChatInput
        ) continue;
        if (command.defaultMemberPermissions !== null && command.defaultMemberPermissions !== undefined) continue;
        if (commandHasPermissionOverride(permissionOverrides, command.id)) continue;
        if (excludedCommandNames.has(command.name)) continue;

        const localCommand = interaction.client.commands.get(command.name);
        const categoryId = categoryByCommandName.get(command.name)
            ?? categoryByCommandCategory.get(localCommand?.category);
        if (!categoryId) continue;
        const category = profile.categories.find((entry) => entry.id === categoryId);
        const includeRoot = category.rootCommandNames?.includes(command.name) === true;
        for (const route of commandRoutes(command, { includeRoot })) routes.push({ ...route, categoryId });
    }

    const seenRoutes = new Set();
    return routes.filter((route) => {
        if (seenRoutes.has(route.route)) return false;
        seenRoutes.add(route.route);
        return true;
    });
}

function formatRoute(route) {
    return route.commandId
        ? Discord.chatInputApplicationCommandMention(route.route, route.commandId)
        : `\`/${route.route}\``;
}

function formatCategory(routes, category, { describe }) {
    const isRecommended = (entry) => category.recommendedRoutes.includes(entry.route);
    const recommended = routes.filter(isRecommended)
        .map((entry) => (describe ? `- ${formatRoute(entry)} ${entry.description}` : `- ${formatRoute(entry)}`));
    const others = routes.filter((entry) => !isRecommended(entry)).map((entry) => `\`/${entry.route}\``);
    if (others.length > 0) recommended.push(`${recommended.length > 0 ? 'More: ' : ''}${others.join(' ')}`);
    return recommended.join('\n');
}

function formatGuideContent(content, catalog) {
    return content.replace(/\{([^}]+)\}/gu, (_match, routeName) => (
        formatRoute(getRoute(catalog, routeName) ?? { route: routeName })
    ));
}

function getRoute(catalog, routeName) {
    return catalog.find((entry) => entry.route === routeName);
}

function getCategoryRoutes(catalog, category) {
    const routes = catalog.filter((entry) => entry.categoryId === category.id);
    for (const routeName of category.recommendedRoutes) {
        const recommended = getRoute(catalog, routeName);
        if (recommended && recommended.categoryId !== category.id) {
            throw new Error(`Help route /${routeName} is recommended outside its assigned category.`);
        }
    }
    return sortCategoryRoutes(routes, category.recommendedRoutes);
}

function buildLinkRow(links) {
    return new Discord.ActionRowBuilder().addComponents(...links.map(({ label, url, emoji }) => (
        new Discord.ButtonBuilder().setStyle(Discord.ButtonStyle.Link).setLabel(label).setURL(url).setEmoji(emoji)
    )));
}

function buildGuideBlocks(guide, catalog) {
    if (!guide) return [];
    return [
        { kind: 'text', content: `## ${guide.title}\n${guide.description}` },
        {
            kind: 'collapsible',
            items: guide.steps.map(({ content, ...step }) => ({
                ...step,
                blocks: [{ kind: 'text', content: formatGuideContent(content, catalog) }],
            })),
        },
    ];
}

function buildCommandBlocks(profile, catalog, options) {
    const items = profile.categories.flatMap((category) => {
        const routes = getCategoryRoutes(catalog, category);
        if (routes.length < 1) return [];
        return [{
            label: category.title,
            description: `${routes.length} command${routes.length === 1 ? '' : 's'}`,
            blocks: [{ kind: 'text', content: formatCategory(routes, category, options) }],
        }];
    });
    if (items.length < 1) return [];
    return [
        { kind: 'text', content: `## Commands\n${profile.commandsDescription}` },
        { kind: 'collapsible', items },
    ];
}

function countBlockText(blocks) {
    return blocks.reduce((total, block) => total
        + (block.content?.length ?? 0)
        + countBlockText((block.items ?? []).flatMap((item) => item.blocks)), 0);
}

function buildEditorBlocks(profile, catalog) {
    const guide = buildGuideBlocks(profile.guide, catalog);
    const detailed = [...guide, ...buildCommandBlocks(profile, catalog, { describe: true })];
    if (profile.welcome.length + countBlockText(detailed) <= PANEL_TEXT_LIMIT) return detailed;
    return [...guide, ...buildCommandBlocks(profile, catalog, { describe: false })];
}

function renderHelpPanel({ catalog, profile }) {
    const document = createUXPanelDocument({
        title: `Welcome to the ${profile.communityName}`,
        description: profile.welcome,
        accentColor: getIdentityBrandColor(),
        thumbnailUrl: profile.welcomeThumbnailUrl ?? getCommunityEmbedAuthor().iconURL,
        editorBlocks: buildEditorBlocks(profile, catalog),
        actions: profile.links ? [buildLinkRow(profile.links)] : [],
        ephemeral: false,
    });
    return sanitizeMessageEditOptions(renderComponentsV2(document).payload);
}

async function execute(interaction) {
    await interaction.deferReply();
    try {
        const profile = getHelpProfile();
        const catalog = await loadPublicCommandCatalog(interaction, profile);
        return await interaction.editReply(renderHelpPanel({ catalog, profile }));
    }
    catch (error) {
        console.error('Help could not be displayed:', error);
        await interaction.deleteReply();
        return interaction.followUp({
            content: 'Help is unavailable right now. Please try again shortly.',
            flags: Discord.MessageFlags.Ephemeral,
        });
    }
}

module.exports = {
    data: new Discord.SlashCommandBuilder()
        .setName('help')
        .setDescription('Get started with AX, learn about our community and browse commands')
        .setContexts(Discord.InteractionContextType.Guild),
    permissions: 0,
    registrationScope: 'global',
    supportedBotIdentities: Object.freeze(['Warden', 'GuardianAI']),
    execute,
    commandRoutes,
    getCategoryRoutes,
    loadPublicCommandCatalog,
    renderHelpPanel,
    sortCategoryRoutes,
};
