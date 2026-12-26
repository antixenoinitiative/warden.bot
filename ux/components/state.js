'use strict';

const Discord = require('discord.js');
const { getChildComponents } = require('./budget');

const CLICKABLE_TYPES = new Set([Discord.ComponentType.Button, Discord.ComponentType.MenuActionItem]);

function snapshotMessageComponents(message) {
    const components = (message?.components ?? []).map((component) => component?.toJSON?.() ?? component);
    return JSON.parse(JSON.stringify(components));
}

function cloneComponents(components = []) {
    return JSON.parse(JSON.stringify(components));
}

function buildLoadingComponents(components, clickedCustomId, { label = '...' } = {}) {
    const loading = cloneComponents(components);
    const visit = (component) => {
        if (component?.custom_id) {
            component.disabled = true;
            if (CLICKABLE_TYPES.has(component.type) && component.custom_id === clickedCustomId) {
                component.label = label;
                delete component.emoji;
            }
        }
        for (const child of getChildComponents(component)) visit(child);
    };
    for (const component of loading) visit(component);
    return loading;
}

module.exports = {
    buildLoadingComponents,
    snapshotMessageComponents,
};
