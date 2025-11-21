// ==================== ENHANCED LOGGER ====================
class Logger {
    static log(level, msg, data = {}) {
        const timestamp = new Date().toISOString();
        const logEntry = `[${level}] ${timestamp} - ${msg}`;
        console.log(logEntry);
    }

    static info(msg, data) { this.log('INFO', msg, data); }
    static warn(msg, data) { this.log('WARN', msg, data); }
    static error(msg, data) { this.log('ERROR', msg, data); }
    static debug(msg, data) { this.log('DEBUG', msg, data); }
    static success(msg, data) { this.log('SUCCESS', msg, data); }
}

module.exports = Logger;