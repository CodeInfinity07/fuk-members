const WebSocket = require('ws');
const CONFIG = require('./config');
const Logger = require('./logger');

// ==================== UTILITIES ====================
const Utils = {
    generateId: () => `${Date.now()}_${Math.random().toString(36).substr(2, 9)}`,
    delay: (ms) => new Promise(resolve => setTimeout(resolve, ms)),

    createAuthMessage: (bot) => JSON.stringify({
        RH: "jo",
        PU: "",
        PY: JSON.stringify({ KEY: bot.ep, EP: bot.key }),
        EN: true
    }),

    createJoinClubMessage: (clubCode) => JSON.stringify({
        RH: "CBC",
        PU: "CJ",
        PY: JSON.stringify({
            IDX: "1",
            CID: clubCode.toString(),
            PI: {
                GA: false, NM: "♜NAILA DON♜", XP: 0, AD: "", ABI: "", CV: 289, WS: 0, PT: 3, LV: 1,
                snuid: "", GC: "GOHO9614", PBI: "", VT: 0, TID: 0, SEI: {}, AF: "", LVT: 0, AV: "",
                UI: "683c3e356aac4e0001161afa", CLR: [], SLBR: 0, LLC: "PK"
            },
            JTY: "15", CF: 0
        })
    }),

    createLeaveClubMessage: () => JSON.stringify({
        RH: "CBC",
        PU: "LC",
        PY: JSON.stringify({
            IDX: "1",
            TY: 0
        })
    }),

    sendMessage: (ws, message) => {
        if (ws && ws.readyState === WebSocket.OPEN) {
            try {
                const base64 = Buffer.from(message, 'utf8').toString('base64');
                ws.send(base64);
                return true;
            } catch (error) {
                Logger.error(`Failed to send message: ${error.message}`);
                return false;
            }
        }
        return false;
    },

    decodeFrame: (frame) => {
        try {
            const lengthByte = frame[1] & 127;
            let offset = 2;

            if (lengthByte === 126) offset = 4;
            else if (lengthByte === 127) offset = 10;

            const payload = frame.slice(offset);
            const base64Data = payload.toString().startsWith("ey") ? payload.toString() : frame.toString();
            const jsonString = Buffer.from(base64Data, 'base64').toString('utf-8');
            return JSON.parse(jsonString);
        } catch (error) {
            return {};
        }
    },

    async withRetry(operation, maxRetries = 2, delay = CONFIG.DELAYS.RETRY_DELAY) {
        let lastError;

        for (let attempt = 0; attempt <= maxRetries; attempt++) {
            try {
                return await operation(attempt);
            } catch (error) {
                lastError = error;
                if (attempt < maxRetries) {
                    Logger.warn(`Attempt ${attempt + 1} failed, retrying in ${delay}ms: ${error.message}`);
                    await Utils.delay(delay);
                }
            }
        }

        throw lastError;
    }
};

module.exports = Utils;