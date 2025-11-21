const CONFIG = require('../config');
const Logger = require('../logger');
const Utils = require('../utils');
const StateManager = require('../stateManager');
const BotConnection = require('../botConnection');

class NameChangeHandler {
    constructor(connectionManager) {
        this.connectionManager = connectionManager;
        this.namesList = [];
        this.currentNameIndex = 0;
    }

    // Get next name from the rotation list
    getNextName() {
        if (this.namesList.length === 0) return null;
        const name = this.namesList[this.currentNameIndex];
        this.currentNameIndex = (this.currentNameIndex + 1) % this.namesList.length;
        return name;
    }

    // Set the list of names to rotate through
    setNamesList(names) {
        this.namesList = names.filter(name => name && name.trim());
        this.currentNameIndex = 0;
        Logger.info(`Name list updated with ${this.namesList.length} names`);
    }

    async changeNameForBot(bot, index, assignedName) {
        const State = StateManager.getState();
        const botConnection = new BotConnection(bot, index, this.connectionManager, true, false);

        return new Promise(async (resolve) => {
            let resolved = false;

            const cleanup = (result) => {
                if (resolved) return;
                resolved = true;
                botConnection.cleanup();
                resolve(result);
            };

            const timeout = setTimeout(() => {
                if (!resolved) {
                    Logger.warn(`Name change timeout for ${bot.name}`);
                    cleanup({ success: false, error: 'Timeout' });
                }
            }, 2000);

            try {
                botConnection.on('authenticated', () => {
                    // Send the name change command after authentication
                    setTimeout(() => {

                        if (botConnection.ws && botConnection.ws.readyState === 1) {
                            botConnection.changeName(assignedName);
                            Logger.success(`Name changed for ${bot.name} to: ${assignedName}`);

                            // Wait a bit for the server to process
                            setTimeout(() => {
                                clearTimeout(timeout);
                                cleanup({ success: true, newName: assignedName });
                            }, 2000);
                        } else {
                            clearTimeout(timeout);
                            cleanup({ success: false, error: 'WebSocket not ready' });
                        }
                    }, 1000);
                });

                botConnection.on('error', (error) => {
                    clearTimeout(timeout);
                    Logger.error(`Name change failed for ${bot.name}: ${error.message}`);
                    cleanup({ success: false, error: error.message });
                });

                await botConnection.connect('namechange');

            } catch (error) {
                clearTimeout(timeout);
                cleanup({ success: false, error: error.message });
            }
        });
    }

    async run() {
        const State = StateManager.getState();

        if (State.nameChange.isRunning) {
            Logger.warn('Name change already running');
            return;
        }

        if (this.namesList.length === 0) {
            Logger.warn('No names in the rotation list');
            return;
        }

        const eligible = State.membership.bots.filter(bot =>
            bot.hasOwnProperty('membership') && bot.membership
        );

        if (eligible.length === 0) {
            Logger.warn('No eligible bots for name change');
            return;
        }

        Logger.info(`Starting name change for ${eligible.length} eligible bots`);

        State.nameChange = {
            isRunning: true,
            totalEligible: eligible.length,
            completed: 0,
            failed: 0,
            processing: 0,
            namesList: [...this.namesList],
            results: []
        };

        for (let i = 0; i < eligible.length && State.nameChange.isRunning; i++) {
            const bot = eligible[i];
            const originalIndex = State.membership.bots.findIndex(b => b.name === bot.name);
            const assignedName = this.getNextName();

            if (!assignedName) {
                Logger.error(`No name available for bot ${bot.name}`);
                State.nameChange.failed++;
                continue;
            }

            State.nameChange.processing = 1;

            Logger.info(`Changing name for ${bot.name} to ${assignedName} (${i + 1}/${eligible.length})`);

            try {
                const result = await this.changeNameForBot(bot, originalIndex, assignedName);

                State.nameChange.completed++;
                State.nameChange.results.push({
                    bot: bot.name,
                    newName: result.newName,
                    success: true
                });

                if (originalIndex >= 0) {
                    StateManager.updateBot(originalIndex, {
                        displayName: result.newName,
                        lastNameChange: new Date().toISOString()
                    });
                }

            } catch (error) {
                State.nameChange.failed++;
                Logger.error(`Unexpected error changing name for ${bot.name}: ${error.message}`);
            }

            State.nameChange.processing = 0;

            // Small delay between bots
            if (i < eligible.length - 1 && State.nameChange.isRunning) {
                await Utils.delay(1000);
            }
        }

        State.nameChange.isRunning = false;
        State.nameChange.processing = 0;

        Logger.success(`Name change completed: ${State.nameChange.completed} successful, ${State.nameChange.failed} failed`);
    }

    stop() {
        const State = StateManager.getState();
        State.nameChange.isRunning = false;
        Logger.info('Name change stopped');
    }
}

module.exports = NameChangeHandler;