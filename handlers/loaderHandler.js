const WebSocket = require('ws');
const CONFIG = require('../config');
const Logger = require('../logger');
const Utils = require('../utils');
const StateManager = require('../stateManager');
const FileManager = require('../fileManager');
const BotConnection = require('../botConnection');

class LoaderHandler {
    constructor(connectionManager) {
        this.connectionManager = connectionManager;
        this.activeConnections = new Map();
    }

    async connectBot(bot, index) {
        const State = StateManager.getState();
        const connectionId = `loader_${Utils.generateId()}_${bot.name}`;
        const botConnection = new BotConnection(bot, index, this.connectionManager, true, false);

        return new Promise(async (resolve) => {
            let resolved = false;
            let keepaliveInterval = null;
            let connectTimeout = null;

            const cleanup = (result, clearKeepalive = true) => {
                if (resolved) return;
                resolved = true;

                if (connectTimeout) {
                    clearTimeout(connectTimeout);
                    connectTimeout = null;
                }

                if (clearKeepalive && keepaliveInterval) {
                    Logger.debug(`Clearing keepalive interval for loader bot ${bot.name}`);
                    clearInterval(keepaliveInterval);
                    keepaliveInterval = null;
                }

                // Remove event listeners
                botConnection.removeAllListeners('authenticated');
                botConnection.removeAllListeners('error');

                resolve(result);
            };

            // Set timeout for connection
            connectTimeout = setTimeout(() => {
                Logger.warn(`Loader connect timeout for ${bot.name}`);
                botConnection.cleanup();
                cleanup({ success: false, error: 'Timeout' }, true);
            }, CONFIG.TIMEOUTS.LOADER_CONNECT || 30000);

            try {
                // Update state to show connecting
                StateManager.updateLoaderBot(index, { 
                    connecting: true, 
                    connected: false, 
                    failed: false 
                });

                // Set up one-time event listeners
                botConnection.once('authenticated', () => {
                    Logger.success(`Loader bot ${bot.name} authenticated successfully`);
                    
                    // Clear the timeout
                    if (connectTimeout) {
                        clearTimeout(connectTimeout);
                        connectTimeout = null;
                    }

                    // Set up keepalive
                    Logger.debug(`Starting keepalive for ${bot.name}`);
                    keepaliveInterval = setInterval(() => {
                        if (botConnection.ws && botConnection.ws.readyState === WebSocket.OPEN) {
                            botConnection.sendPingMessage();
                        } else {
                            Logger.warn(`WebSocket not ready for keepalive: ${bot.name}`);
                            clearInterval(keepaliveInterval);
                            keepaliveInterval = null;
                        }
                    }, CONFIG.LOADER_SETTINGS?.KEEPALIVE_INTERVAL || 30000);

                    // Store connection info
                    const connectionData = {
                        connectionId,
                        botConnection,
                        bot,
                        index,
                        connected: true,
                        joined: false,
                        keepaliveInterval,
                        createdAt: Date.now()
                    };

                    State.loader.connections.set(connectionId, connectionData);
                    this.activeConnections.set(connectionId, connectionData);

                    // Update bot state
                    StateManager.updateLoaderBot(index, {
                        connecting: false,
                        connected: true,
                        failed: false,
                        connectionId
                    });

                    cleanup({ success: true, connectionId }, false);
                });

                botConnection.once('error', (error) => {
                    Logger.error(`Loader connect failed for ${bot.name}: ${error.message}`);
                    
                    StateManager.updateLoaderBot(index, {
                        connecting: false,
                        connected: false,
                        failed: true,
                        error: error.message
                    });
                    
                    cleanup({ success: false, error: error.message }, true);
                });

                // Initiate connection
                Logger.debug(`Connecting loader bot ${bot.name}`);
                await botConnection.connect('loader');

            } catch (error) {
                Logger.error(`Exception connecting ${bot.name}: ${error.message}`);
                cleanup({ success: false, error: error.message }, true);
            }
        });
    }

    async joinBot(connectionId) {
        const State = StateManager.getState();
        const connectionInfo = State.loader.connections.get(connectionId);
        
        if (!connectionInfo) {
            Logger.error(`Connection ${connectionId} not found`);
            return { success: false, error: 'Connection not found' };
        }

        const { botConnection, bot, index } = connectionInfo;

        // Check if WebSocket is still open
        if (!botConnection.ws || botConnection.ws.readyState !== WebSocket.OPEN) {
            Logger.error(`WebSocket not ready for ${bot.name}`);
            return { success: false, error: 'WebSocket not ready' };
        }

        return new Promise((resolve) => {
            let resolved = false;
            let joinTimeout = null;

            const cleanup = (result) => {
                if (resolved) return;
                resolved = true;

                if (joinTimeout) {
                    clearTimeout(joinTimeout);
                    joinTimeout = null;
                }

                // Remove temporary event listeners
                botConnection.removeAllListeners('clubJoined');
                
                resolve(result);
            };

            // Set timeout for join operation
            joinTimeout = setTimeout(() => {
                Logger.warn(`Join timeout for loader bot ${bot.name}`);
                cleanup({ success: false, error: 'Join timeout' });
            }, CONFIG.TIMEOUTS.LOADER_JOIN || 30000);

            // Update state to show joining
            StateManager.updateLoaderBot(index, { 
                joining: true, 
                joined: false 
            });

            // Set up one-time event listener for club joined
            botConnection.once('clubJoined', () => {
                Logger.success(`Loader bot ${bot.name} joined club successfully`);

                // Update connection info
                connectionInfo.joined = true;
                State.loader.connections.set(connectionId, connectionInfo);
                this.activeConnections.set(connectionId, connectionInfo);

                // Update bot state
                StateManager.updateLoaderBot(index, {
                    joining: false,
                    joined: true
                });

                cleanup({ success: true });
            });

            // Send join club command
            Logger.debug(`Sending join command for ${bot.name} to club ${State.loader.clubCode}`);
            try {
                botConnection.joinClub(State.loader.clubCode);
            } catch (error) {
                Logger.error(`Error sending join command for ${bot.name}: ${error.message}`);
                cleanup({ success: false, error: error.message });
            }
        });
    }

    async run(clubCode, botCount = null) {
        const State = StateManager.getState();

        if (State.loader.isRunning) {
            Logger.warn('Loader already running');
            return { success: false, message: 'Loader already running' };
        }

        // Load all available bots
        const allBots = await FileManager.loadLoaderBots();
        if (allBots.length === 0) {
            Logger.warn('No loader bots available');
            return { success: false, message: 'No loader bots available' };
        }

        // Determine how many bots to use
        let botsToUse = allBots.length;
        if (botCount && botCount > 0) {
            botsToUse = Math.min(parseInt(botCount), allBots.length);
            Logger.info(`Using ${botsToUse} out of ${allBots.length} available bots`);
        }

        // Slice the array to get only the required number of bots
        const bots = allBots.slice(0, botsToUse);

        Logger.info(`Starting loader for ${bots.length} bots with club code: ${clubCode}`);

        // Initialize state
        State.loader = {
            isRunning: true,
            isConnecting: true,
            isJoining: false,
            totalBots: bots.length,
            availableBots: allBots.length,
            connected: 0,
            joined: 0,
            failed: 0,
            clubCode: clubCode,
            startTime: Date.now(),
            bots: bots.map((bot, idx) => ({
                ...bot,
                index: idx,
                connecting: false,
                connected: false,
                joining: false,
                joined: false,
                failed: false,
                connectionId: null,
                error: null
            })),
            connections: new Map()
        };

        // Clear any existing connections
        this.activeConnections.clear();

        // Connect bots sequentially
        for (let i = 0; i < bots.length; i++) {
            if (!State.loader.isRunning) {
                Logger.warn('Loader stopped during connection phase');
                break;
            }

            const bot = State.loader.bots[i];
            Logger.info(`Connecting loader bot ${i + 1}/${bots.length}: ${bot.name}`);

            try {
                const result = await this.connectBot(bot, i);

                if (result.success) {
                    State.loader.connected++;
                    Logger.success(`Connected ${State.loader.connected}/${bots.length} bots`);
                } else {
                    State.loader.failed++;
                    Logger.error(`Failed to connect ${bot.name}: ${result.error}`);
                }
            } catch (error) {
                State.loader.failed++;
                Logger.error(`Exception connecting ${bot.name}: ${error.message}`);
            }

            // Add delay between connections
            if (i < bots.length - 1 && State.loader.isRunning) {
                await Utils.delay(CONFIG.DELAYS?.LOADER_BETWEEN_CONNECTS || 500);
            }
        }

        State.loader.isConnecting = false;
        
        const summary = `Loader connect phase completed: ${State.loader.connected} connected, ${State.loader.failed} failed`;
        Logger.success(summary);

        if (State.loader.connected === 0) {
            State.loader.isRunning = false;
            Logger.warn('No loader bots connected, stopping loader');
            return { success: false, message: 'No bots connected successfully' };
        }

        return { 
            success: true, 
            message: summary,
            connected: State.loader.connected,
            failed: State.loader.failed
        };
    }

    async joinAllBots() {
        const State = StateManager.getState();

        if (!State.loader.isRunning) {
            Logger.warn('Loader not running');
            return { success: false, message: 'Loader not running' };
        }

        if (State.loader.isJoining) {
            Logger.warn('Already joining');
            return { success: false, message: 'Already joining' };
        }

        const activeConnections = Array.from(State.loader.connections.entries())
            .filter(([id, conn]) => conn.connected && !conn.joined);

        if (activeConnections.length === 0) {
            Logger.warn('No connected bots available to join');
            return { success: false, message: 'No connected bots to join' };
        }

        Logger.info(`Starting club join for ${activeConnections.length} connected bots`);
        State.loader.isJoining = true;
        State.loader.joined = 0;

        let successCount = 0;
        let failCount = 0;

        // Join bots sequentially
        for (let i = 0; i < activeConnections.length; i++) {
            if (!State.loader.isRunning) {
                Logger.warn('Loader stopped during join phase');
                break;
            }

            const [connectionId, connectionInfo] = activeConnections[i];
            Logger.info(`Joining bot ${i + 1}/${activeConnections.length}: ${connectionInfo.bot.name}`);

            try {
                const result = await this.joinBot(connectionId);

                if (result.success) {
                    State.loader.joined++;
                    successCount++;
                    Logger.success(`Joined ${State.loader.joined} bots to club`);
                } else {
                    failCount++;
                    Logger.error(`Failed to join ${connectionInfo.bot.name}: ${result.error}`);
                }
            } catch (error) {
                failCount++;
                Logger.error(`Exception joining ${connectionInfo.bot.name}: ${error.message}`);
            }

            // Add delay between joins
            if (i < activeConnections.length - 1 && State.loader.isRunning) {
                await Utils.delay(CONFIG.DELAYS?.LOADER_BETWEEN_JOINS || 500);
            }
        }

        State.loader.isJoining = false;
        
        const summary = `Join phase completed: ${successCount} joined, ${failCount} failed`;
        Logger.success(summary);

        return {
            success: true,
            message: summary,
            joined: successCount,
            failed: failCount
        };
    }

    async stop() {
        const State = StateManager.getState();

        if (!State.loader.isRunning) {
            Logger.warn('Loader not running');
            return { success: false, message: 'Loader not running' };
        }

        Logger.info('Stopping loader and disconnecting all bots...');
        State.loader.isRunning = false;

        // Process all connections for cleanup
        const cleanupPromises = [];
        
        State.loader.connections.forEach((connectionInfo, connectionId) => {
            if (connectionInfo.botConnection) {
                cleanupPromises.push(
                    new Promise((resolve) => {
                        try {
                            // Clear keepalive interval
                            if (connectionInfo.keepaliveInterval) {
                                clearInterval(connectionInfo.keepaliveInterval);
                                Logger.debug(`Stopped keepalive for ${connectionInfo.bot.name}`);
                            }

                            // Send leave command if joined
                            if (connectionInfo.joined && connectionInfo.botConnection.ws?.readyState === WebSocket.OPEN) {
                                connectionInfo.botConnection.leaveClub();
                                Logger.debug(`Sent leave command for ${connectionInfo.bot.name}`);
                            }

                            // Cleanup connection
                            connectionInfo.botConnection.cleanup();
                            resolve({ success: true, bot: connectionInfo.bot.name });
                        } catch (error) {
                            Logger.error(`Error stopping bot ${connectionInfo.bot.name}: ${error.message}`);
                            resolve({ success: false, bot: connectionInfo.bot.name, error: error.message });
                        }
                    })
                );
            }
        });

        // Wait for all cleanup operations
        const results = await Promise.allSettled(cleanupPromises);
        
        // Clear all tracking
        this.activeConnections.clear();
        State.loader.connections.clear();
        
        // Reset loader state
        StateManager.resetLoaderState();

        const successCount = results.filter(r => r.status === 'fulfilled' && r.value?.success).length;
        const failCount = results.length - successCount;

        Logger.success(`Loader stopped: ${successCount} bots disconnected, ${failCount} errors`);
        
        return {
            success: true,
            message: 'Loader stopped',
            disconnected: successCount,
            errors: failCount
        };
    }
}

module.exports = LoaderHandler;