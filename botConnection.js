const WebSocket = require('ws');
const { EventEmitter } = require('events');
const CONFIG = require('./config');
const Logger = require('./logger');
const Utils = require('./utils');

// ==================== BOT CONNECTION CLASS ====================
class BotConnection extends EventEmitter {
    constructor(bot, index, connectionManager, skipJoin = false, handleMicInvites = true) {
        super();
        this.bot = bot;
        this.index = index;
        this.connectionManager = connectionManager;
        this.connection = null;
        this.ws = null;
        this.isAuthenticated = false;
        this.isInClub = false;
        this.skipJoin = skipJoin;
        this.handleMicInvites = handleMicInvites;
        this.sequenceNumber = 2;
        this.timeouts = new Map();
        this.status = 'idle';
    }

    async connect(taskType = 'general') {
        try {
            this.status = 'connecting';
            this.connection = await this.connectionManager.acquireConnection({
                type: taskType,
                botName: this.bot.name,
                botIndex: this.index
            });

            this.ws = this.connection.ws;
            this.setupEventHandlers();
            this.status = 'connected';
            this.emit('connected');

            return true;
        } catch (error) {
            this.status = 'failed';
            this.emit('error', error);
            throw error;
        }
    }

    setupEventHandlers() {
        if (!this.ws) return;

        this.ws.on('open', () => {
            Logger.debug(`Bot ${this.bot.name} WebSocket opened`);
            this.authenticate();
        });

        this.ws.on('message', (data) => {
            try {
                const msg = Utils.decodeFrame(data);
                this.handleMessage(msg);
            } catch (error) {
                Logger.error(`Message parse error for ${this.bot.name}: ${error.message}`);
            }
        });

        this.ws.on('error', (error) => {
            Logger.error(`WebSocket error for ${this.bot.name}: ${error.message}`);
            this.emit('error', error);
        });

        this.ws.on('close', () => {
            Logger.debug(`WebSocket closed for ${this.bot.name}`);
            this.cleanup();
            this.emit('disconnected');
        });
    }

    authenticate() {
        if (!Utils.sendMessage(this.ws, Utils.createAuthMessage(this.bot))) {
            this.emit('error', new Error('Failed to send auth message'));
            return;
        }

        this.timeouts.set('auth', setTimeout(() => {
            this.emit('error', new Error('Authentication timeout'));
        }, CONFIG.TIMEOUTS.AUTH_RESPONSE));

        if (!this.skipJoin) {
            setTimeout(() => {
                this.joinClub();
                this.emit('authenticated');

            }, CONFIG.DELAYS.INITIAL_AUTH);
        } else {

            setTimeout(() => {
                this.emit('authenticated');
            }, CONFIG.DELAYS.INITIAL_AUTH);
        }
    }

    joinClub(clubCode = null) {
        const code = clubCode || CONFIG.CLUB_CODE;
        if (!Utils.sendMessage(this.ws, Utils.createJoinClubMessage(code))) {
            this.emit('error', new Error('Failed to send join club message'));
            return;
        }

        this.timeouts.set('clubJoin', setTimeout(() => {
            if (!this.isInClub) {
                this.emit('error', new Error('Club join timeout'));
            }
        }, CONFIG.TIMEOUTS.CLUB_JOIN));
    }

    leaveClub() {
        return Utils.sendMessage(this.ws, Utils.createLeaveClubMessage());
    }

    handleMessage(msg) {
        if (this.timeouts.has('auth')) {
            clearTimeout(this.timeouts.get('auth'));
            this.timeouts.delete('auth');
        }

        if (msg.TH === "cr") {
            console.log(`Received error message for ${this.bot.name}`);
        }

        if (msg.PU === "CJA" || msg.PU === "REA") {
            this.isInClub = true;
            this.clearTimeout('clubJoin');
            this.emit('clubJoined');
        }

        if (msg.PU === "GOMPA") {
            this.handleMembershipResponse(msg);
        }

        if (this.handleMicInvites && msg.RH === "CBC" && msg.PU === "SMI") {
            this.handleMicInvite(msg);
        }

        this.emit('message', msg);
    }

    handleMembershipResponse(msg) {
        if (!msg.PY?.ER) {
            const smp = Number(msg.PY?.DP?.SMP?.P) || 0;
            const mtsp = Number(msg.PY?.DP?.MTSP?.P) || 0;

            const membershipData = {
                membership: true,
                message: smp === 200,
                micTime: mtsp === 600,
                lastChecked: new Date().toISOString()
            };

            this.emit('membershipChecked', membershipData);
        } else {
            const code = CONFIG.CLUB_CODE;

            const joinMembership = {
                RH: "CBC",
                PU: "CMS",
                PY: JSON.stringify({
                    CID: `${code}`
                })
            };

            Utils.sendMessage(this.ws, JSON.stringify(joinMembership));

            this.emit('membershipChecked', {
                membership: false,
                message: false,
                micTime: false,
                lastChecked: new Date().toISOString()
            });
        }
    }

    handleMicInvite(msg) {
        Logger.info(`Mic invite received for ${this.bot.name}`);

        const response = {
            RH: "CBC",
            PU: "TMS",
            SQ: this.sequenceNumber++,
            PY: JSON.stringify({ MN: 1, TM: true, RS: true })
        };

        if (Utils.sendMessage(this.ws, JSON.stringify(response))) {
            this.emit('micInviteAccepted');
        }
    }

    sendClubMessage(message) {
        const msg = {
            RH: "CBC",
            PU: "CM",
            PY: JSON.stringify({
                CID: CONFIG.CLUB_CODE.toString(),
                MG: message
            }),
            SQ: this.sequenceNumber++,
            EN: false
        };

        return Utils.sendMessage(this.ws, JSON.stringify(msg));
    }

    sendMicCommand() {
        return this.sendClubMessage("/mic");
    }

    checkMembershipStatus() {
        const msg = {
            RH: "CBC",
            PU: "GOMP",
            PY: JSON.stringify({ CID: CONFIG.CLUB_CODE.toString() })
        };

        return Utils.sendMessage(this.ws, JSON.stringify(msg));
    }

    sendPingMessage() {
        const msg = {
            RH: "JO",
            PU: "",
            PY: JSON.stringify({})
        };

        return Utils.sendMessage(this.ws, JSON.stringify(msg));
    }

    changeName(assignedName) {
        const msg = {
            RH: "us",
            PU: "EP",
            PY: JSON.stringify({
                UN: `${assignedName}`
            })
        }
        console.log(msg)
        return Utils.sendMessage(this.ws, JSON.stringify(msg));
    }

    clearTimeout(name) {
        if (this.timeouts.has(name)) {
            clearTimeout(this.timeouts.get(name));
            this.timeouts.delete(name);
        }
    }

    cleanup() {
        this.status = 'disconnected';

        this.timeouts.forEach((timeout, name) => {
            clearTimeout(timeout);
        });
        this.timeouts.clear();

        if (this.connection) {
            this.connection.cleanup();
            this.connection = null;
        }

        this.ws = null;
        this.isAuthenticated = false;
        this.isInClub = false;
    }
}

module.exports = BotConnection;