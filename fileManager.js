const fs = require('fs').promises;
const CONFIG = require('./config');
const Logger = require('./logger');

// ==================== ENHANCED FILE MANAGER ====================
const FileManager = {
    async loadBots() {
        try {
            const data = await fs.readFile(CONFIG.BOTS_FILE, 'utf8');
            const bots = JSON.parse(data);
            const validBots = Array.isArray(bots) ? bots.filter(bot =>
                bot && bot.name && bot.key && bot.ep
            ) : [];
            Logger.info(`Loaded ${validBots.length} valid bots from ${CONFIG.BOTS_FILE}`);
            return validBots;
        } catch (error) {
            Logger.warn(`Could not load ${CONFIG.BOTS_FILE}: ${error.message}`);
            return [];
        }
    },

    async loadLoaderBots() {
        try {
            const data = await fs.readFile(CONFIG.LOADER_BOTS_FILE, 'utf8');
            const bots = JSON.parse(data);
            const validBots = Array.isArray(bots) ? bots.filter(bot =>
                bot && bot.name && bot.key && bot.ep
            ) : [];
            Logger.info(`Loaded ${validBots.length} valid loader bots from ${CONFIG.LOADER_BOTS_FILE}`);
            return validBots;
        } catch (error) {
            Logger.warn(`Could not load ${CONFIG.LOADER_BOTS_FILE}: ${error.message}`);
            return [];
        }
    },

    async saveBots(bots) {
        try {
            const backup = `${CONFIG.BOTS_FILE}.backup.${Date.now()}`;

            try {
                await fs.copyFile(CONFIG.BOTS_FILE, backup);
            } catch (backupError) {
                Logger.warn(`Backup creation failed: ${backupError.message}`);
            }

            await fs.writeFile(CONFIG.BOTS_FILE, JSON.stringify(bots, null, 2));
            Logger.success(`Saved ${bots.length} bots to file`);
            return true;
        } catch (error) {
            Logger.error(`Save failed: ${error.message}`);
            return false;
        }
    },

    async saveLoaderBots(bots) {
        try {
            const backup = `${CONFIG.LOADER_BOTS_FILE}.backup.${Date.now()}`;

            try {
                await fs.copyFile(CONFIG.LOADER_BOTS_FILE, backup);
            } catch (backupError) {
                Logger.warn(`Loader bots backup creation failed: ${backupError.message}`);
            }

            await fs.writeFile(CONFIG.LOADER_BOTS_FILE, JSON.stringify(bots, null, 2));
            Logger.success(`Saved ${bots.length} loader bots to file`);
            return true;
        } catch (error) {
            Logger.error(`Save loader bots failed: ${error.message}`);
            return false;
        }
    },

    async saveMembers(members) {
        try {
            await fs.writeFile(CONFIG.MEMBERS_FILE, JSON.stringify(members, null, 2));
            Logger.success(`Saved ${members.length} members to file`);
            return true;
        } catch (error) {
            Logger.error(`Save members failed: ${error.message}`);
            return false;
        }
    }
};

module.exports = FileManager;