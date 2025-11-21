const express = require('express');
const cors = require('cors');
const path = require('path');

// Import configuration and utilities
const CONFIG = require('./config');
const Logger = require('./logger');
const Utils = require('./utils');

// Import managers
const ConnectionManager = require('./connectionManager');
const FileManager = require('./fileManager');
const StateManager = require('./stateManager');

// Import handlers
const MembershipHandler = require('./handlers/membershipHandler');
const MessageHandler = require('./handlers/messageHandler');
const MicHandler = require('./handlers/micHandler');
const LoaderHandler = require('./handlers/loaderHandler');
const NameChangeHandler = require('./handlers/nameChangeHandler');

// ==================== INITIALIZE MANAGERS ====================
const connectionManager = new ConnectionManager(250);

// Initialize handlers
const membershipHandler = new MembershipHandler(connectionManager);
const messageHandler = new MessageHandler(connectionManager);
const micHandler = new MicHandler(connectionManager);
const loaderHandler = new LoaderHandler(connectionManager);
const nameChangeHandler = new NameChangeHandler(connectionManager);

// Connection manager event logging
connectionManager.on('queueUpdate', (stats) => {
    if (stats.queued > 5) {
        Logger.warn(`High connection queue: ${stats.queued} pending`);
    }
});

// ==================== EXPRESS APP SETUP ====================
const app = express();
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.use(express.static('public'));

// ==================== API ROUTES ====================

// Health check
app.get('/api/health', (req, res) => {
    res.json({
        success: true,
        status: 'healthy',
        uptime: process.uptime(),
        memory: process.memoryUsage(),
        timestamp: new Date().toISOString()
    });
});

// Config routes
app.get('/api/config/club-code', (req, res) => {
    try {
        res.json({
            success: true,
            clubCode: CONFIG.CLUB_CODE
        });
    } catch (error) {
        Logger.error(`Get club code error: ${error.message}`);
        res.status(500).json({ success: false, message: error.message });
    }
});

app.post('/api/config/club-code', (req, res) => {
    try {
        const { clubCode } = req.body;

        if (!clubCode || !clubCode.toString().trim()) {
            return res.json({ success: false, message: 'Club code is required' });
        }

        const newClubCode = parseInt(clubCode.toString().trim());

        if (isNaN(newClubCode)) {
            return res.json({ success: false, message: 'Club code must be a valid number' });
        }

        CONFIG.CLUB_CODE = newClubCode;
        Logger.success(`Club code updated to: ${CONFIG.CLUB_CODE}`);

        res.json({
            success: true,
            message: 'Club code updated successfully',
            clubCode: CONFIG.CLUB_CODE
        });
    } catch (error) {
        Logger.error(`Update club code error: ${error.message}`);
        res.status(500).json({ success: false, message: error.message });
    }
});

// Membership routes
app.get('/api/membership/status', async (req, res) => {
    try {
        const State = StateManager.getState();
        const shouldReload = req.query.reload === 'true';

        if (shouldReload) {
            await StateManager.reloadBotsFromFile();
        }

        const memberCount = State.membership.bots.filter(bot => bot.membership === true).length;
        const messageCompleteCount = State.membership.bots.filter(bot => bot.message === true).length;
        const micCompleteCount = State.membership.bots.filter(bot => bot.micTime === true).length;

        res.json({
            success: true,
            isChecking: State.membership.isRunning,
            totalBots: State.membership.totalBots,
            completed: State.membership.completed,
            failed: State.membership.failed,
            bots: State.membership.bots,
            summary: {
                total: State.membership.totalBots,
                members: memberCount,
                messageComplete: messageCompleteCount,
                micComplete: micCompleteCount
            },
            uptime: State.membership.startTime ? Date.now() - State.membership.startTime : 0,
            connectionStats: connectionManager.getStats(),
            reloaded: shouldReload,
            sourceFile: CONFIG.BOTS_FILE
        });
    } catch (error) {
        Logger.error(`Membership status error: ${error.message}`);
        res.status(500).json({ success: false, message: error.message });
    }
});

app.post('/api/membership/start', async (req, res) => {
    try {
        const State = StateManager.getState();

        if (State.membership.isRunning) {
            return res.json({ success: false, message: 'Membership check already running' });
        }

        const bots = await FileManager.loadBots();
        if (bots.length === 0) {
            return res.json({ success: false, message: 'No valid bots found in file' });
        }

        State.membership = {
            isRunning: true,
            totalBots: bots.length,
            bots: bots.map(bot => ({
                name: bot.name,
                key: bot.key,
                ep: bot.ep,
                gc: bot.gc,
                snuid: bot.snuid,
                ui: bot.ui,
                checking: false,
                status: 'idle',
                lastError: null
            })),
            startTime: Date.now(),
            completed: 0,
            failed: 0
        };

        res.json({ success: true, message: 'Membership check started', totalBots: bots.length });

        membershipHandler.run().catch(error => {
            Logger.error(`Membership check failed: ${error.message}`);
        });

    } catch (error) {
        Logger.error(`Membership start error: ${error.message}`);
        res.status(500).json({ success: false, message: error.message });
    }
});

app.post('/api/membership/stop', (req, res) => {
    try {
        membershipHandler.stop();
        res.json({ success: true, message: 'Membership check stopped' });
    } catch (error) {
        Logger.error(`Membership stop error: ${error.message}`);
        res.status(500).json({ success: false, message: error.message });
    }
});

// Message task routes
app.get('/api/message-task/status', (req, res) => {
    try {
        const State = StateManager.getState();
        res.json({
            success: true,
            taskStatus: {
                ...State.messageTask,
                eligibleBots: State.membership.bots.filter(bot =>
                    bot.hasOwnProperty('membership') && bot.membership && !bot.message
                ).length
            }
        });
    } catch (error) {
        Logger.error(`Message task status error: ${error.message}`);
        res.status(500).json({
            success: false,
            message: error.message,
            taskStatus: { isRunning: false, totalEligible: 0, completed: 0, processing: 0, remaining: 0, failed: 0 }
        });
    }
});

app.post('/api/message-task/start', async (req, res) => {
    try {
        const State = StateManager.getState();

        if (State.messageTask.isRunning) {
            return res.json({ success: false, message: 'Message task already running' });
        }

        const eligible = State.membership.bots.filter(bot =>
            bot.hasOwnProperty('membership') && bot.membership && !bot.message
        );

        if (eligible.length === 0) {
            return res.json({ success: false, message: 'No eligible bots for message task' });
        }

        res.json({ success: true, message: 'Message task started', totalEligible: eligible.length });

        messageHandler.run().catch(error => {
            Logger.error(`Message task failed: ${error.message}`);
        });

    } catch (error) {
        Logger.error(`Message task start error: ${error.message}`);
        res.status(500).json({ success: false, message: error.message });
    }
});

app.post('/api/message-task/stop', (req, res) => {
    try {
        messageHandler.stop();
        res.json({ success: true, message: 'Message task stopped' });
    } catch (error) {
        Logger.error(`Message task stop error: ${error.message}`);
        res.status(500).json({ success: false, message: error.message });
    }
});

// Mic task routes
app.get('/api/mic-task/status', (req, res) => {
    try {
        const State = StateManager.getState();
        res.json({
            success: true,
            taskStatus: {
                ...State.micTask,
                eligibleBots: State.membership.bots.filter(bot =>
                    bot.hasOwnProperty('membership') && bot.membership && !bot.micTime
                ).length,
                activeConnections: Array.from(State.micTask.connections.values()).map(conn => ({
                    connectionId: conn.connectionId,
                    botName: conn.bot.name,
                    onMic: conn.onMic,
                    uptime: Date.now() - conn.createdAt,
                    lastActivity: Date.now() - conn.lastActivity
                }))
            }
        });
    } catch (error) {
        Logger.error(`Mic task status error: ${error.message}`);
        res.status(500).json({
            success: false,
            message: error.message,
            taskStatus: { isRunning: false, totalEligible: 0, completed: 0, connected: 0, remaining: 0, failed: 0 }
        });
    }
});

app.post('/api/mic-task/start', async (req, res) => {
    try {
        const State = StateManager.getState();

        if (State.micTask.isRunning) {
            return res.json({ success: false, message: 'Mic task already running' });
        }

        const eligible = State.membership.bots.filter(bot =>
            bot.hasOwnProperty('membership') && bot.membership && !bot.micTime
        );

        if (eligible.length === 0) {
            return res.json({ success: false, message: 'No eligible bots for mic task' });
        }

        res.json({ success: true, message: 'Mic task started', totalEligible: eligible.length });

        micHandler.run().catch(error => {
            Logger.error(`Mic task failed: ${error.message}`);
        });

    } catch (error) {
        Logger.error(`Mic task start error: ${error.message}`);
        res.status(500).json({ success: false, message: error.message });
    }
});

app.post('/api/mic-task/stop', (req, res) => {
    try {
        micHandler.stop();
        res.json({ success: true, message: 'Mic task stopped' });
    } catch (error) {
        Logger.error(`Mic task stop error: ${error.message}`);
        res.status(500).json({ success: false, message: error.message });
    }
});

// Name change routes
app.get('/api/name-change/status', (req, res) => {
    try {
        const State = StateManager.getState();
        res.json({
            success: true,
            nameChangeStatus: {
                isRunning: State.nameChange?.isRunning || false,
                totalEligible: State.nameChange?.totalEligible || 0,
                completed: State.nameChange?.completed || 0,
                failed: State.nameChange?.failed || 0,
                processing: State.nameChange?.processing || 0,
                namesList: State.nameChange?.namesList || [],
                results: State.nameChange?.results || [],
                eligibleBots: State.membership.bots.filter(bot =>
                    bot.hasOwnProperty('membership') && bot.membership
                ).length
            }
        });
    } catch (error) {
        Logger.error(`Name change status error: ${error.message}`);
        res.status(500).json({
            success: false,
            message: error.message,
            nameChangeStatus: { isRunning: false, totalEligible: 0, completed: 0, failed: 0 }
        });
    }
});

app.post('/api/name-change/start', async (req, res) => {
    try {
        const State = StateManager.getState();
        const { names } = req.body;

        if (State.nameChange?.isRunning) {
            return res.json({ success: false, message: 'Name change already running' });
        }

        if (!names || !Array.isArray(names) || names.length === 0) {
            return res.json({ success: false, message: 'Please provide a list of names' });
        }

        const eligible = State.membership.bots.filter(bot =>
            bot.hasOwnProperty('membership') && bot.membership
        );

        if (eligible.length === 0) {
            return res.json({ success: false, message: 'No eligible bots for name change' });
        }

        // Set the names list
        nameChangeHandler.setNamesList(names);

        res.json({ 
            success: true, 
            message: 'Name change started', 
            totalEligible: eligible.length,
            nameCount: names.length
        });

        nameChangeHandler.run().catch(error => {
            Logger.error(`Name change failed: ${error.message}`);
        });

    } catch (error) {
        Logger.error(`Name change start error: ${error.message}`);
        res.status(500).json({ success: false, message: error.message });
    }
});

app.post('/api/name-change/stop', (req, res) => {
    try {
        nameChangeHandler.stop();
        res.json({ success: true, message: 'Name change stopped' });
    } catch (error) {
        Logger.error(`Name change stop error: ${error.message}`);
        res.status(500).json({ success: false, message: error.message });
    }
});

// Loader routes
app.get('/api/loader/status', (req, res) => {
    try {
        const State = StateManager.getState();
        res.json({
            success: true,
            loaderStatus: {
                ...State.loader,
                sourceFile: CONFIG.LOADER_BOTS_FILE,
                availableBots: State.loader.availableBots || State.loader.totalBots,
                activeConnections: Array.from(State.loader.connections.values()).map(conn => ({
                    connectionId: conn.connectionId,
                    botName: conn.bot.name,
                    connected: conn.connected,
                    joined: conn.joined
                }))
            }
        });
    } catch (error) {
        Logger.error(`Loader status error: ${error.message}`);
        res.status(500).json({
            success: false,
            message: error.message,
            loaderStatus: {
                isRunning: false,
                isConnecting: false,
                isJoining: false,
                totalBots: 0,
                availableBots: 0,
                connected: 0,
                joined: 0,
                failed: 0,
                clubCode: '2341357',
                bots: [],
                sourceFile: CONFIG.LOADER_BOTS_FILE
            }
        });
    }
});

app.get('/api/loader/bot-count', async (req, res) => {
    try {
        const loaderBots = await FileManager.loadLoaderBots();
        res.json({
            success: true,
            totalBots: loaderBots.length,
            sourceFile: CONFIG.LOADER_BOTS_FILE,
            bots: loaderBots.map(bot => ({ name: bot.name }))
        });
    } catch (error) {
        Logger.error(`Loader bot count error: ${error.message}`);
        res.status(500).json({
            success: false,
            message: error.message,
            totalBots: 0,
            sourceFile: CONFIG.LOADER_BOTS_FILE
        });
    }
});

app.post('/api/loader/connect', async (req, res) => {
    try {
        const State = StateManager.getState();
        const { clubCode, botCount } = req.body;  // Add botCount

        if (!clubCode || !clubCode.trim()) {
            return res.json({ success: false, message: 'Club code is required' });
        }

        if (State.loader.isRunning) {
            return res.json({ success: false, message: 'Loader already running' });
        }

        const loaderBots = await FileManager.loadLoaderBots();
        if (loaderBots.length === 0) {
            return res.json({
                success: false,
                message: `No loader bots found in ${CONFIG.LOADER_BOTS_FILE}. Please ensure the file exists and contains valid bot data.`
            });
        }

        // Validate bot count if provided
        let finalBotCount = null;
        if (botCount !== undefined && botCount !== null && botCount !== '') {
            const count = parseInt(botCount);
            if (isNaN(count) || count < 1) {
                return res.json({ success: false, message: 'Bot count must be a positive number' });
            }
            finalBotCount = Math.min(count, loaderBots.length);
        } else {
            finalBotCount = loaderBots.length;
        }

        res.json({
            success: true,
            message: `Loader connect started with ${finalBotCount} out of ${loaderBots.length} bots`,
            clubCode: clubCode.trim(),
            totalBots: finalBotCount,
            availableBots: loaderBots.length
        });

        loaderHandler.run(clubCode.trim(), finalBotCount).catch(error => {
            Logger.error(`Loader connect failed: ${error.message}`);
            State.loader.isRunning = false;
        });

    } catch (error) {
        Logger.error(`Loader connect start error: ${error.message}`);
        res.status(500).json({ success: false, message: error.message });
    }
});

app.post('/api/loader/join', async (req, res) => {
    try {
        const State = StateManager.getState();

        if (!State.loader.isRunning || State.loader.isJoining) {
            return res.json({ success: false, message: 'Loader not ready for joining' });
        }

        if (State.loader.connected === 0) {
            return res.json({ success: false, message: 'No connected loader bots to join' });
        }

        res.json({ success: true, message: 'Club join started for loader bots' });

        loaderHandler.joinAllBots().catch(error => {
            Logger.error(`Loader join failed: ${error.message}`);
            State.loader.isJoining = false;
        });

    } catch (error) {
        Logger.error(`Loader join start error: ${error.message}`);
        res.status(500).json({ success: false, message: error.message });
    }
});

app.post('/api/loader/stop', async (req, res) => {
    try {
        const State = StateManager.getState();

        if (!State.loader.isRunning) {
            return res.json({ success: false, message: 'Loader not running' });
        }

        loaderHandler.stop().catch(error => {
            Logger.error(`Loader stop error: ${error.message}`);
        });

        res.json({ success: true, message: 'Loader stopped' });

    } catch (error) {
        Logger.error(`Loader stop error: ${error.message}`);
        res.status(500).json({ success: false, message: error.message });
    }
});

// Stats route
app.get('/api/connections/stats', (req, res) => {
    try {
        const State = StateManager.getState();
        const stats = connectionManager.getStats();
        const systemStats = {
            memory: process.memoryUsage(),
            uptime: process.uptime(),
            platform: process.platform,
            nodeVersion: process.version
        };

        res.json({
            success: true,
            connectionStats: stats,
            systemStats: systemStats,
            taskStats: {
                membership: State.membership,
                messageTask: State.messageTask,
                micTask: {
                    ...State.micTask,
                    activeConnections: State.micTask.connections.size
                },
                loader: {
                    ...State.loader,
                    activeConnections: State.loader.connections.size
                }
            },
            fileConfig: {
                mainBotsFile: CONFIG.BOTS_FILE,
                loaderBotsFile: CONFIG.LOADER_BOTS_FILE,
                membersFile: CONFIG.MEMBERS_FILE
            }
        });
    } catch (error) {
        Logger.error(`Stats error: ${error.message}`);
        res.status(500).json({ success: false, message: error.message });
    }
});

// Dashboard route
app.get('/', (req, res) => {
    const dashboardPath = path.join(__dirname, 'public', 'dashboard.html');
    res.sendFile(dashboardPath);
});

// Global error handler
app.use((error, req, res, next) => {
    Logger.error(`Server error: ${error.message}`);
    res.status(500).json({
        success: false,
        message: 'Internal server error',
        error: process.env.NODE_ENV === 'development' ? error.message : undefined
    });
});

// 404 handler
app.use((req, res) => {
    res.status(404).json({
        success: false,
        message: `Route ${req.method} ${req.path} not found`
    });
});

// ==================== SERVER STARTUP ====================
app.listen(CONFIG.PORT, async () => {
    Logger.success(`Server running on port ${CONFIG.PORT}`);
    Logger.info(`Dashboard: http://localhost:${CONFIG.PORT}`);
    Logger.info(`Max connections: ${CONFIG.MAX_CONNECTIONS}`);
    Logger.info(`Main bots file: ${CONFIG.BOTS_FILE}`);
    Logger.info(`Loader bots file: ${CONFIG.LOADER_BOTS_FILE}`);

    // Resource monitoring
    setInterval(() => {
        const mem = process.memoryUsage();
        const memMB = Math.round(mem.heapUsed / 1024 / 1024);
        const connStats = connectionManager.getStats();
        const State = StateManager.getState();

        if (memMB > 250) {
            Logger.warn(`High memory usage: ${memMB}MB`);
            if (global.gc) {
                global.gc();
                Logger.info('Garbage collection triggered');
            }
        }

        if (connStats.active > 0 || connStats.queued > 0) {
            Logger.info(`Connections: ${connStats.active}/${connStats.max} active, ${connStats.pending} pending, ${connStats.queued} queued`);
        }

        let activeTasks = [];
        if (State.membership.isRunning) activeTasks.push(`membership (${State.membership.bots.length} bots)`);
        if (State.messageTask.isRunning) activeTasks.push('messages');
        if (State.micTask.isRunning) activeTasks.push('mic');
        if (State.loader.isRunning) activeTasks.push(`loader (${State.loader.bots.length} loader bots)`);

        if (activeTasks.length > 0) {
            Logger.info(`Active tasks: ${activeTasks.join(', ')}`);
        }

    }, 60000);

    // Load initial data
    try {
        await StateManager.reloadBotsFromFile();
        Logger.success(`Loaded ${StateManager.getState().membership.totalBots} bots from ${CONFIG.BOTS_FILE}`);

        const loaderBots = await FileManager.loadLoaderBots();
        Logger.info(`Loader system ready with ${loaderBots.length} bots available from ${CONFIG.LOADER_BOTS_FILE}`);
    } catch (error) {
        Logger.error(`Failed to load initial data: ${error.message}`);
    }

    Logger.info('Server initialization completed');
});

// Graceful shutdown
const shutdown = (signal) => {
    Logger.info(`Received ${signal}, shutting down gracefully...`);

    membershipHandler.stop();
    messageHandler.stop();
    micHandler.stop();
    nameChangeHandler.stop();
    loaderHandler.stop().catch(error => {
        Logger.error(`Loader shutdown error: ${error.message}`);
    });

    connectionManager.cleanup();

    Logger.success('Shutdown completed');
    process.exit(0);
};

process.on('SIGINT', () => shutdown('SIGINT'));
process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('uncaughtException', (error) => {
    Logger.error(`Uncaught Exception: ${error.message}`);
    console.error(error.stack);
    shutdown('uncaughtException');
});
process.on('unhandledRejection', (reason, promise) => {
    Logger.error(`Unhandled Rejection at: ${promise}, reason: ${reason}`);
});