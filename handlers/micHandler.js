const CONFIG = require('../config');
const Logger = require('../logger');
const Utils = require('../utils');
const StateManager = require('../stateManager');
const FileManager = require('../fileManager');
const BotConnection = require('../botConnection');

// ==================== MIC HANDLER ====================
class MicHandler {
    constructor(connectionManager) {
        this.connectionManager = connectionManager;
    }

    async connectBotForMic(bot, originalIndex) {
        const State = StateManager.getState();
        const connectionId = `mic_${Utils.generateId()}_${bot.name}`;
        const botConnection = new BotConnection(bot, originalIndex, this.connectionManager, false, true);

        return new Promise(async (resolve) => {
            let resolved = false;
            let micCheckInterval = null;

            const connectionState = {
                connectionId,
                bot,
                originalIndex,
                botConnection,
                onMic: false,
                createdAt: Date.now(),
                lastActivity: Date.now()
            };

            const cleanup = (result) => {
                if (resolved) return;
                resolved = true;

                if (micCheckInterval) clearInterval(micCheckInterval);
                State.micTask.connections.delete(connectionId);
                botConnection.cleanup();

                Logger.debug(`Cleaned up mic connection for ${bot.name}`);
                resolve(result);
            };

            const timeout = setTimeout(() => {
                Logger.warn(`Mic task timeout for ${bot.name}`);
                cleanup({ success: false, error: 'Timeout' });
            }, CONFIG.TIMEOUTS.MIC_TASK);

            try {
                botConnection.on('clubJoined', () => {
                    Logger.info(`${bot.name} joined club for mic task`);
                    State.micTask.connections.set(connectionId, connectionState);
                    botConnection.sendMicCommand()
                    micCheckInterval = setInterval(() => {
                        if (!State.micTask.isRunning) {
                            clearTimeout(timeout);
                            cleanup({ success: false, error: 'Task stopped' });
                            return;
                        }

                        const currentState = State.micTask.connections.get(connectionId);
                        if (!currentState) return;

                        if (!currentState.onMic) {
                            if (!botConnection.sendMicCommand()) {
                                clearTimeout(timeout);
                                cleanup({ success: false, error: 'Failed to send /mic command' });
                            }
                        } else {
                            botConnection.checkMembershipStatus();
                        }

                        currentState.lastActivity = Date.now();
                    }, CONFIG.MIC_SETTINGS.CHECK_INTERVAL);
                });

                botConnection.on('micInviteAccepted', () => {
                    Logger.success(`${bot.name} accepted mic invite`);
                    const currentState = State.micTask.connections.get(connectionId);
                    if (currentState) {
                        currentState.onMic = true;
                        currentState.lastActivity = Date.now();
                    }
                });

                botConnection.on('membershipChecked', (membershipData) => {
                    if (membershipData.micTime) {
                        Logger.success(`Mic task completed for ${bot.name}`);
                        clearTimeout(timeout);
                        cleanup({ success: true, data: membershipData });
                    }
                });

                botConnection.on('error', (error) => {
                    clearTimeout(timeout);
                    Logger.error(`Mic task failed for ${bot.name}: ${error.message}`);
                    cleanup({ success: false, error: error.message });
                });

                botConnection.on('disconnected', () => {
                    clearTimeout(timeout);
                    Logger.warn(`Bot ${bot.name} disconnected unexpectedly`);
                    cleanup({ success: false, error: 'Disconnected' });
                });

                await botConnection.connect('mic');

            } catch (error) {
                clearTimeout(timeout);
                cleanup({ success: false, error: error.message });
            }
        });
    }

    async processQueue() {
        const State = StateManager.getState();
        if (!State.micTask.isRunning) return;

        const currentConnections = State.micTask.connections.size;
        const maxConcurrent = CONFIG.MIC_SETTINGS.MAX_CONCURRENT;

        if (currentConnections >= maxConcurrent) return;

        const nextBot = State.micTask.queue.shift();
        if (!nextBot) return;

        Logger.info(`Processing bot: ${nextBot.name}`);

        try {
            const result = await this.connectBotForMic(nextBot.bot, nextBot.originalIndex);

            if (result.success) {
                State.micTask.completed++;
                if (nextBot.originalIndex >= 0) {
                    StateManager.updateBot(nextBot.originalIndex, { micTime: true });
                }
                Logger.success(`Mic task completed for ${nextBot.bot.name}`);
            } else {
                State.micTask.failed++;
                Logger.error(`Mic task failed for ${nextBot.bot.name}: ${result.error}`);
            }

        } catch (error) {
            State.micTask.failed++;
            Logger.error(`Unexpected error for ${nextBot.bot.name}: ${error.message}`);
        }

        setTimeout(() => this.processQueue(), 1000);
    }

    async run() {
        const State = StateManager.getState();

        if (State.micTask.isRunning) {
            Logger.warn('Mic task already running');
            return;
        }

        const eligible = State.membership.bots.filter(bot =>
            bot.hasOwnProperty('membership') && bot.membership && !bot.micTime
        );

        if (eligible.length === 0) {
            Logger.warn('No eligible bots for mic task');
            return;
        }

        Logger.info(`Starting mic task for ${eligible.length} eligible bots`);

        const queue = eligible.map((bot, index) => ({
            bot,
            originalIndex: State.membership.bots.findIndex(b => b.name === bot.name)
        }));

        State.micTask = {
            isRunning: true,
            totalEligible: eligible.length,
            completed: 0,
            failed: 0,
            connections: new Map(),
            queue
        };

        // Start initial concurrent connections
        const initialCount = Math.min(CONFIG.MIC_SETTINGS.MAX_CONCURRENT, queue.length);
        for (let i = 0; i < initialCount; i++) {
            setTimeout(() => this.processQueue(), i * 3000);
        }

        // Monitor progress
        const monitor = setInterval(() => {
            if (!State.micTask.isRunning) {
                clearInterval(monitor);
                return;
            }

            const totalProcessed = State.micTask.completed + State.micTask.failed;
            const remaining = State.micTask.totalEligible - totalProcessed;

            if (totalProcessed >= State.micTask.totalEligible) {
                this.finishTask(monitor);
            } else {
                Logger.debug(`Progress: Connected: ${State.micTask.connections.size}, Completed: ${State.micTask.completed}, Failed: ${State.micTask.failed}, Remaining: ${remaining}`);
            }
        }, 5000);
    }

    finishTask(monitor) {
        const State = StateManager.getState();

        State.micTask.isRunning = false;
        State.micTask.connections.forEach(conn => conn.botConnection?.cleanup());
        State.micTask.connections.clear();

        clearInterval(monitor);

        Logger.success(`Mic task completed: ${State.micTask.completed} successful, ${State.micTask.failed} failed`);
        FileManager.saveBots(State.membership.bots);
    }

    stop() {
        const State = StateManager.getState();
        State.micTask.isRunning = false;

        State.micTask.connections.forEach(conn => conn.botConnection?.cleanup());
        State.micTask.connections.clear();

        if (State.micTask.queue) {
            State.micTask.queue = [];
        }

        Logger.info('Mic task stopped and connections cleaned up');
    }
}

module.exports = MicHandler;