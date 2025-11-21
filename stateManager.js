const CONFIG = require('./config');
const FileManager = require('./fileManager');
const Logger = require('./logger');

// ==================== ENHANCED STATE MANAGER ====================
const State = {
    membership: {
        isRunning: false,
        totalBots: 0,
        bots: [],
        startTime: null,
        completed: 0,
        failed: 0
    },
    messageTask: {
        isRunning: false,
        totalEligible: 0,
        completed: 0,
        processing: 0,
        remaining: 0,
        failed: 0
    },
    micTask: {
        isRunning: false,
        totalEligible: 0,
        completed: 0,
        connected: 0,
        remaining: 0,
        connections: new Map(),
        failed: 0
    },
    // In the initial state object
    nameChange: {
        isRunning: false,
        totalEligible: 0,
        completed: 0,
        failed: 0,
        processing: 0,
        namesList: [],
        results: []
    },
    loader: {
        isRunning: false,
        isConnecting: false,
        isJoining: false,
        totalBots: 0,
        connected: 0,
        joined: 0,
        failed: 0,
        clubCode: CONFIG.CLUB_CODE.toString(),
        bots: [],
        connections: new Map()
    }
};

const StateManager = {
    getState() {
        return State;
    },

    updateBot(index, updates) {
        if (index >= 0 && index < State.membership.bots.length) {
            Object.assign(State.membership.bots[index], updates);
        }
    },

    updateLoaderBot(index, updates) {
        if (index >= 0 && index < State.loader.bots.length) {
            Object.assign(State.loader.bots[index], updates);
        }
    },

    async reloadBotsFromFile() {
        const bots = await FileManager.loadBots();

        State.membership.totalBots = bots.length;
        State.membership.bots = bots.map(bot => ({
            name: bot.name,
            key: bot.key,
            ep: bot.ep,
            gc: bot.gc,
            snuid: bot.snuid,
            ui: bot.ui,
            checking: false,
            status: 'idle',
            lastError: null,
            ...(bot.membership !== undefined && {
                membership: bot.membership,
                message: bot.message,
                micTime: bot.micTime,
                lastChecked: bot.lastChecked
            })
        }));

        Logger.info(`Reloaded ${State.membership.totalBots} bots from file`);
        return bots;
    },

    resetTaskState(taskName) {
        if (State[taskName]) {
            Object.assign(State[taskName], {
                isRunning: false,
                completed: 0,
                processing: 0,
                remaining: 0,
                failed: 0
            });
        }
    },

    resetLoaderState() {
        State.loader = {
            isRunning: false,
            isConnecting: false,
            isJoining: false,
            totalBots: 0,
            connected: 0,
            joined: 0,
            failed: 0,
            clubCode: CONFIG.CLUB_CODE.toString(),
            bots: [],
            connections: new Map()
        };
    }
};

module.exports = StateManager;