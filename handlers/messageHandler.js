const WebSocket = require('ws');
const CONFIG = require('../config');
const Logger = require('../logger');
const Utils = require('../utils');
const StateManager = require('../stateManager');
const FileManager = require('../fileManager');
const BotConnection = require('../botConnection');

// ==================== MESSAGE HANDLER ====================
class MessageHandler {
    constructor(connectionManager) {
        this.connectionManager = connectionManager;
    }

    async sendMessagesForBot(bot, index) {
        const State = StateManager.getState();
        const botConnection = new BotConnection(bot, index, this.connectionManager, false, false);

        return new Promise(async (resolve, reject) => {
            let resolved = false;
            let messageCount = 0;
            let messageInterval = null;

            const cleanup = (result) => {
                if (resolved) return;
                resolved = true;

                if (messageInterval) {
                    clearInterval(messageInterval);
                    messageInterval = null;
                }

                botConnection.cleanup();
                resolve(result);
            };

            const timeout = setTimeout(() => {
                if (!resolved) {
                    Logger.warn(`Message task timeout for ${bot.name} (sent ${messageCount}/${CONFIG.MESSAGE_SETTINGS.TOTAL_MESSAGES})`);
                    cleanup({ success: false, error: 'Timeout', messagesSent: messageCount });
                }
            }, CONFIG.TIMEOUTS.MESSAGE_TASK);

            try {
                botConnection.on('clubJoined', () => {
                    Logger.info(`Starting message sending for ${bot.name}`);

                    messageInterval = setInterval(() => {
                        if (!State.messageTask.isRunning) {
                            Logger.info(`Message task stopped, stopping ${bot.name}`);
                            clearTimeout(timeout);
                            cleanup({ success: false, error: 'Task stopped', messagesSent: messageCount });
                            return;
                        }

                        if (botConnection.ws?.readyState !== WebSocket.OPEN) {
                            Logger.error(`Connection lost for ${bot.name} after ${messageCount} messages`);
                            clearTimeout(timeout);
                            cleanup({ success: false, error: 'Connection lost', messagesSent: messageCount });
                            return;
                        }

                        if (botConnection.sendClubMessage(messageCount.toString())) {
                            messageCount++;
                            Logger.debug(`${bot.name} sent message ${messageCount}/${CONFIG.MESSAGE_SETTINGS.TOTAL_MESSAGES}`);

                            if (messageCount >= CONFIG.MESSAGE_SETTINGS.TOTAL_MESSAGES) {
                                Logger.success(`${bot.name} completed all ${CONFIG.MESSAGE_SETTINGS.TOTAL_MESSAGES} messages`);
                                clearTimeout(timeout);
                                clearInterval(messageInterval);
                                messageInterval = null;

                                setTimeout(() => {
                                    cleanup({ success: true, messagesSent: messageCount });
                                }, 1000);
                            }
                        } else {
                            Logger.error(`Failed to send message for ${bot.name}`);
                            clearTimeout(timeout);
                            cleanup({ success: false, error: 'Failed to send message', messagesSent: messageCount });
                        }
                    }, CONFIG.DELAYS.BETWEEN_MESSAGES);
                });

                botConnection.on('error', (error) => {
                    clearTimeout(timeout);
                    Logger.error(`Message task failed for ${bot.name}: ${error.message} (sent ${messageCount} messages)`);
                    cleanup({ success: false, error: error.message, messagesSent: messageCount });
                });

                await botConnection.connect('message');

            } catch (error) {
                clearTimeout(timeout);
                cleanup({ success: false, error: error.message, messagesSent: messageCount });
            }
        });
    }

    async run() {
        const State = StateManager.getState();

        if (State.messageTask.isRunning) {
            Logger.warn('Message task already running');
            return;
        }

        const eligible = State.membership.bots.filter(bot =>
            bot.hasOwnProperty('membership') && bot.membership && !bot.message
        );

        if (eligible.length === 0) {
            Logger.warn('No eligible bots for message task');
            return;
        }

        Logger.info(`Starting message task for ${eligible.length} eligible bots`);

        State.messageTask = {
            isRunning: true,
            totalEligible: eligible.length,
            completed: 0,
            processing: 0,
            remaining: eligible.length,
            failed: 0
        };

        for (let i = 0; i < eligible.length && State.messageTask.isRunning; i++) {
            const bot = eligible[i];
            const originalIndex = State.membership.bots.findIndex(b => b.name === bot.name);

            State.messageTask.processing = 1;
            State.messageTask.remaining = eligible.length - i;

            Logger.info(`Processing message task for ${bot.name} (${i + 1}/${eligible.length})`);

            try {
                const result = await this.sendMessagesForBot(bot, originalIndex);

                if (result.success) {
                    State.messageTask.completed++;
                    Logger.success(`Message task completed for ${bot.name}`);

                    if (originalIndex >= 0) {
                        StateManager.updateBot(originalIndex, { message: true });
                    }
                } else {
                    State.messageTask.failed++;
                    Logger.error(`Message task failed for ${bot.name}: ${result.error}`);
                }
            } catch (error) {
                State.messageTask.failed++;
                Logger.error(`Unexpected error in message task for ${bot.name}: ${error.message}`);
            }

            State.messageTask.processing = 0;

            // if (i < eligible.length - 1 && State.messageTask.isRunning) {
            //     await Utils.delay(2000);
            // }
        }

        State.messageTask.isRunning = false;
        State.messageTask.processing = 0;
        State.messageTask.remaining = 0;

        Logger.success(`Message task completed: ${State.messageTask.completed} successful, ${State.messageTask.failed} failed`);

        await FileManager.saveBots(State.membership.bots);
    }

    stop() {
        const State = StateManager.getState();
        State.messageTask.isRunning = false;
        Logger.info('Message task stopped');
    }
}

module.exports = MessageHandler;