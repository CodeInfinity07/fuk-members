const WebSocket = require('ws');
const crypto = require('crypto');
const { EventEmitter } = require('events');
const CONFIG = require('./config');
const Logger = require('./logger');
const Utils = require('./utils');

// ==================== ENHANCED CONNECTION MANAGER ====================
class ConnectionManager extends EventEmitter {
    constructor(maxConnections = 10) {
        super();
        this.maxConnections = maxConnections;
        this.activeConnections = new Map();
        this.pendingConnections = 0;
        this.connectionQueue = [];
        this.stats = {
            created: 0,
            released: 0,
            failed: 0,
            timeouts: 0,
            rejected: 0
        };
    }

    async acquireConnection(metadata = {}) {
        return new Promise((resolve, reject) => {
            const request = {
                resolve,
                reject,
                metadata,
                timestamp: Date.now(),
                timeout: setTimeout(() => {
                    this._removeFromQueue(request);
                    this.stats.timeouts++;
                    reject(new Error('Connection request timeout'));
                }, CONFIG.TIMEOUTS.CONNECTION_REQUEST)
            };

            if (this._tryAcquireImmediate(request)) {
                clearTimeout(request.timeout);
                return;
            }

            this.connectionQueue.push(request);
            this.emit('queueUpdate', this.getStats());
        });
    }

    _tryAcquireImmediate(request) {
        const totalInUse = this.activeConnections.size + this.pendingConnections;

        if (totalInUse >= this.maxConnections) {
            return false;
        }

        this.pendingConnections++;

        const createConnection = async () => {
            try {
                const ws = new WebSocket(CONFIG.WEBSOCKET_URL, {
                    headers: {
                        'Host': 'ws.ls.superkinglabs.com',
                        'Upgrade': 'websocket',
                        'Connection': 'Upgrade',
                        'Sec-WebSocket-Key': crypto.randomBytes(16).toString('base64'),
                        'Sec-WebSocket-Version': '13',
                        'Accept': '*/*',
                        'Origin': CONFIG.WEBSOCKET_ORIGIN,
                        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36'
                    },
                    timeout: 15000
                });

                const connectionId = Utils.generateId();
                const connectionInfo = {
                    id: connectionId,
                    ws: ws,
                    metadata: request.metadata,
                    createdAt: Date.now(),
                    cleanup: () => this._releaseConnection(connectionId)
                };

                ws.on('open', () => {
                    Logger.debug(`WebSocket opened: ${connectionId}`);
                    this.emit('connectionOpened', connectionInfo);
                });

                ws.on('error', (error) => {
                    Logger.error(`WebSocket error ${connectionId}: ${error.message}`);
                    this.emit('connectionError', { connectionId, error });
                });

                ws.on('close', (code, reason) => {
                    Logger.debug(`WebSocket closed ${connectionId}: ${code} - ${reason}`);
                    this.emit('connectionClosed', { connectionId, code, reason });
                });

                this.activeConnections.set(connectionId, connectionInfo);
                this.pendingConnections--;
                this.stats.created++;

                Logger.debug(`Connection acquired: ${connectionId} (${this.activeConnections.size}/${this.maxConnections})`);

                request.resolve(connectionInfo);
                setImmediate(() => this._processQueue());

            } catch (error) {
                this.pendingConnections--;
                this.stats.failed++;
                Logger.error(`Connection creation failed: ${error.message}`);
                request.reject(error);
            }
        };

        createConnection();
        return true;
    }

    _releaseConnection(connectionId) {
        const connection = this.activeConnections.get(connectionId);
        if (!connection) return;

        this.activeConnections.delete(connectionId);
        this.stats.released++;

        if (connection.ws && connection.ws.readyState !== WebSocket.CLOSED) {
            try {
                connection.ws.removeAllListeners();
                connection.ws.terminate();
            } catch (error) {
                Logger.debug(`Cleanup error for ${connectionId}: ${error.message}`);
            }
        }

        Logger.debug(`Connection released: ${connectionId} (${this.activeConnections.size}/${this.maxConnections})`);
        this.emit('connectionReleased', { connectionId });
        setImmediate(() => this._processQueue());
    }

    _processQueue() {
        while (this.connectionQueue.length > 0) {
            const request = this.connectionQueue[0];

            if (this._tryAcquireImmediate(request)) {
                clearTimeout(request.timeout);
                this.connectionQueue.shift();
            } else {
                break;
            }
        }
        this.emit('queueUpdate', this.getStats());
    }

    _removeFromQueue(request) {
        const index = this.connectionQueue.indexOf(request);
        if (index !== -1) {
            this.connectionQueue.splice(index, 1);
        }
    }

    getStats() {
        return {
            active: this.activeConnections.size,
            pending: this.pendingConnections,
            queued: this.connectionQueue.length,
            max: this.maxConnections,
            ...this.stats
        };
    }

    cleanup() {
        Logger.info('Cleaning up connection manager...');

        this.connectionQueue.forEach(req => {
            clearTimeout(req.timeout);
            req.reject(new Error('Connection manager shutting down'));
        });
        this.connectionQueue = [];

        this.activeConnections.forEach(conn => {
            try {
                conn.ws.removeAllListeners();
                conn.ws.terminate();
            } catch (error) {
                // Ignore cleanup errors
            }
        });
        this.activeConnections.clear();
        this.pendingConnections = 0;

        Logger.info('Connection manager cleanup completed');
    }
}

module.exports = ConnectionManager;