const CONFIG = require('../config');
const Logger = require('../logger');
const Utils = require('../utils');
const StateManager = require('../stateManager');
const FileManager = require('../fileManager');
const BotConnection = require('../botConnection');

// ==================== MEMBERSHIP HANDLER ====================
class MembershipHandler {
    constructor(connectionManager) {
        this.connectionManager = connectionManager;
    }

    async checkBot(bot, index) {
        const State = StateManager.getState();
        const botConnection = new BotConnection(bot, index, this.connectionManager, false, false);

        return new Promise(async (resolve, reject) => {
            let resolved = false;

            const cleanup = (result) => {
                if (resolved) return;
                resolved = true;
                botConnection.cleanup();
                StateManager.updateBot(index, { checking: false, status: 'idle' });
                resolve(result);
            };

            const timeout = setTimeout(() => {
                if (!resolved) {
                    Logger.warn(`Membership check timeout for ${bot.name}`);
                    cleanup({ success: false, error: 'Timeout' });
                }
            }, CONFIG.TIMEOUTS.MEMBERSHIP_CHECK);

            try {
                StateManager.updateBot(index, { checking: true, status: 'checking' });

                botConnection.on('membershipChecked', (membershipData) => {
                    clearTimeout(timeout);
                    // Only save membership and message status, exclude mic time
                    const filteredData = {
                        membership: membershipData.membership,
                        message: membershipData.message,
                        micTime: membershipData.micTime,
                        lastChecked: membershipData.lastChecked
                    };
                    StateManager.updateBot(index, filteredData);
                    Logger.success(`Membership checked for ${bot.name}: Member=${membershipData.membership}, Message=${membershipData.message}`);
                    cleanup({ success: true, data: filteredData });
                });

                botConnection.on('clubJoined', () => {
                    setTimeout(() => {
                        botConnection.checkMembershipStatus();
                    }, 1000);
                });

                botConnection.on('error', (error) => {
                    clearTimeout(timeout);
                    Logger.error(`Membership check failed for ${bot.name}: ${error.message}`);
                    StateManager.updateBot(index, {
                        checking: false,
                        status: 'failed',
                        lastError: error.message,
                        membership: false,
                        message: false
                    });
                    cleanup({ success: false, error: error.message });
                });

                await botConnection.connect('membership');

            } catch (error) {
                clearTimeout(timeout);
                cleanup({ success: false, error: error.message });
            }
        });
    }

    async run() {
        const State = StateManager.getState();

        Logger.info(`Starting membership check for ${State.membership.bots.length} bots`);
        State.membership.isRunning = true;
        State.membership.startTime = Date.now();
        State.membership.completed = 0;
        State.membership.failed = 0;

        for (let i = 0; i < State.membership.bots.length && State.membership.isRunning; i++) {
            const bot = State.membership.bots[i];
            Logger.info(`Checking ${i + 1}/${State.membership.totalBots}: ${bot.name}`);

            try {
                const result = await this.checkBot(bot, i);
                if (result.success) {
                    State.membership.completed++;
                } else {
                    State.membership.failed++;
                }
            } catch (error) {
                Logger.error(`Unexpected error checking ${bot.name}: ${error.message}`);
                State.membership.failed++;
            }

            // if (i < State.membership.bots.length - 1) {
            //     await Utils.delay(CONFIG.DELAYS.BETWEEN_BOTS);
            // }
        }

        State.membership.isRunning = false;
        Logger.success(`Membership check completed: ${State.membership.completed} successful, ${State.membership.failed} failed`);

        await FileManager.saveBots(State.membership.bots);
        const members = State.membership.bots.filter(bot =>
            bot.hasOwnProperty('membership') && bot.membership
        );
        await FileManager.saveMembers(members);
    }

    stop() {
        const State = StateManager.getState();
        State.membership.isRunning = false;
        Logger.info('Membership check stopped');
    }
}

module.exports = MembershipHandler;