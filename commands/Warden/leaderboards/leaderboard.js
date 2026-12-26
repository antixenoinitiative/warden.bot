const Discord = require("discord.js")
const {
	botLog,
	getCommunityEmbedAuthor,
	getIdentityBrandColor,
} = require('../../../functions');
const { listAceBoard, listSpeedrunBoard } = require('../../../Warden/db/leaderboards/repository')
const { isLeaderboardDisplayed } = require('../../../Warden/leaderboards/policy')
const { createConsoleReporter } = require('../../../logging/consoleReporting')
const { editWithBoard, renderAceBoard, renderSpeedrunBoard } = require('./leaderboardPresentation')
const { showPersonalSpeedruns } = require('./personalLeaderboardPagination')
const report = createConsoleReporter('Leaderboard').forSubsystem('Commands')
function uniqueUsers(rows) {
	const seen = new Set()
	return rows.filter((row) => {
		const userId = String(row.user_id ?? '')
		if (!userId) return true
		if (seen.has(userId)) return false
		seen.add(userId)
		return true
	})
}
function logLeaderboardError(interaction, err) {
	try {
		Promise.resolve(botLog(interaction.guild, new Discord.EmbedBuilder()
			.setDescription('```' + String(err.stack ?? err) + '```')
			.setTitle('⛔ Fatal error experienced'), 2, 'error'))
			.catch(logError => report.error('Discord error report failed', logError))
	} catch (logError) {
		report.error('Discord error report failed', logError)
	}
}
module.exports = {
data: new Discord.SlashCommandBuilder()
	.setName('leaderboard')
	.setDescription('Review the Leaderboards')
	.addSubcommand(subcommand =>
		subcommand
			.setName('speedrun')
			.setDescription('Select a leaderboard')
			.addStringOption(option => option.setName('variant')
				.setDescription('Thargoid Variant')
				.setRequired(true)
				.addChoices(
					{ name:'Cyclops', value:'cyclops' },
					{ name:'Basilisk', value:'basilisk' },
					{ name:'Medusa', value:'medusa' },
					{ name:'Hydra', value:'hydra' }
				)
			)
			.addStringOption(option => option.setName('shipclass')
					.setDescription('Ship Class')
					.setRequired(true)
					.addChoices(
						{ name: 'Small', value: 'small' },
						{ name: 'Medium', value: 'medium' },
						{ name: 'Large', value: 'large' }
				)
			)
			.addBooleanOption(option => option.setName('by-me')
				.setDescription('Privately show all of your approved submissions in this division')
				.setRequired(false)
			)
	)
	.addSubcommand(subcommand =>
		subcommand
			.setName('ace')
			.setDescription('Select an Ace scoring')
			.addStringOption(option => option.setName('shipclass')
					.setDescription('Ship Class')
					.setRequired(true)
					.addChoices(
						{ name: 'Alliance Challenger', value: 'Challenger' },
						{ name: 'Alliance Chieftain', value: 'Chieftain' },
						{ name: 'Fer-de-Lance', value: 'Fdl' },
						{ name: 'Krait Mk II', value: 'Kraitmk2' }
				)
			)
	)
	.addSubcommand(subcommand =>
		subcommand
			.setName('website')
			.setDescription('View website Leaderboard')
	) 
	,
	async execute(interaction) {
		const subcommand = interaction.options.getSubcommand()
		const byMe = subcommand === 'speedrun' && interaction.options.getBoolean('by-me') === true
		await interaction.deferReply(byMe ? { flags: Discord.MessageFlags.Ephemeral } : {});
		if (subcommand === 'website') {
			const embed = new Discord.EmbedBuilder()
				.setColor(getIdentityBrandColor())
				.setTitle(`**Leaderboards**`)
				.setAuthor(getCommunityEmbedAuthor())
				.setDescription(`Check out our famous group of Commanders that have taken the Thargoid culing to the next level!`)
				.setTimestamp()
			const actionRow = new Discord.ActionRowBuilder()
				.addComponents(
					new Discord.ButtonBuilder()
						.setLabel('View Leaderboards')
						.setStyle(Discord.ButtonStyle.Link)
						.setURL('https://antixenoinitiative.com/?page_id=338'),
				)
			await interaction.editReply({ embeds: [embed], components: [actionRow] })
		}
		if (subcommand === 'speedrun') {
			const variant = interaction.options.getString('variant', true)
			const shipClass = interaction.options.getString('shipclass', true)
			try {
				if (!await isLeaderboardDisplayed(interaction.guildId, 'speedrun')) {
					return await interaction.editReply({ content: 'Speedrun leaderboards are currently hidden.' })
				}
				if (byMe) return await showPersonalSpeedruns(interaction, { variant, shipClass })
				const response = await listSpeedrunBoard(variant, shipClass)
				const topTen = uniqueUsers(response).slice(0, 10)
				if (topTen.length > 0) {
					await editWithBoard(interaction, (options) => renderSpeedrunBoard(topTen, variant, shipClass, options))
				} else {
					await interaction.editReply({ content: 'No speedrun records were found for that variant and ship class.' })
				}
			}
			catch (err) {
				report.error('Speedrun board load failed', err, { variant, shipClass })
				await interaction.editReply({ content: 'Unable to load the speedrun leaderboard right now. Please try again later.' })
				logLeaderboardError(interaction, err)
			}
		}
		if (subcommand === 'ace') {
			const discordConvert = {
				"shipClass": interaction.options.getString('shipclass', true),
			}
			try {
				if (!await isLeaderboardDisplayed(interaction.guildId, 'ace')) {
					return await interaction.editReply({ content: 'Ace leaderboards are currently hidden.' })
				}
				const response = uniqueUsers(await listAceBoard(discordConvert.shipClass, { limit: null })).slice(0, 10)
				if (response.length > 0) {
					await editWithBoard(interaction, (options) => renderAceBoard(response, discordConvert.shipClass, options))
				} else {
					await interaction.editReply({ content: 'No ace records were found for that ship class.' })
				}
			}
			catch (err) {
				report.error('Ace board load failed', err, { shipClass: discordConvert.shipClass })
				await interaction.editReply({ content: 'Unable to load the ace leaderboard right now. Please try again later.' })
				logLeaderboardError(interaction, err)
			}

		}
	}
}
