// ==================== CONFIGURATION ====================
const CONFIG = {
    PORT: 3003,
    CLUB_CODE: 2341357,
    BOTS_FILE: './fukrey.json',
    LOADER_BOTS_FILE: './loader.json',
    MEMBERS_FILE: './member_users.json',
    MAX_CONNECTIONS: 10,
    WEBSOCKET_URL: 'ws://ws.ls.superkinglabs.com/ws',
    WEBSOCKET_ORIGIN: 'http://ls.superkinglabs.com',

    TIMEOUTS: {
        MEMBERSHIP_CHECK: 35000,
        MESSAGE_TASK: 60000,
        MIC_TASK: 2100000,
        CONNECTION_REQUEST: 30000,
        AUTH_RESPONSE: 10000,
        CLUB_JOIN: 10000,
        LOADER_CONNECT: 30000,
        LOADER_JOIN: 15000
    },

    DELAYS: {
        BETWEEN_BOTS: 2500,
        BETWEEN_MESSAGES: 100,
        MIC_CHECK_INTERVAL: 25000,
        INITIAL_AUTH: 100,
        RETRY_DELAY: 3000,
        LOADER_BETWEEN_CONNECTS: 500,
        LOADER_BETWEEN_JOINS: 100,
        LOADER_KEEPALIVE_INTERVAL: 15000
    },

    MESSAGE_SETTINGS: {
        TOTAL_MESSAGES: 26,
        RETRY_ATTEMPTS: 2
    },

    MIC_SETTINGS: {
        MAX_CONCURRENT: 10,
        CHECK_INTERVAL: 25000,
        RETRY_ATTEMPTS: 2
    },

    LOADER_SETTINGS: {
        MAX_CONCURRENT_CONNECTIONS: 500,
        MAX_CONCURRENT_JOINS: 300,
        KEEPALIVE_INTERVAL: 10000
    }
};

module.exports = CONFIG;