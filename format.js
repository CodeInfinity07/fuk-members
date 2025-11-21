const fs = require('fs');
const path = require('path');

async function updateBotsWithUserUIDs() {
    try {
        // Read both JSON files
        const usersPath = path.join(__dirname, 'u.json');
        const botsPath = path.join(__dirname, 'fukrey.json');
        
        console.log('Reading users.json...');
        const usersData = JSON.parse(fs.readFileSync(usersPath, 'utf8'));
        
        console.log('Reading azs_bots.json...');
        const botsData = JSON.parse(fs.readFileSync(botsPath, 'utf8'));
        
        // Counter for statistics
        let updatedCount = 0;
        let notFoundCount = 0;
        
        // Process each bot entry
        if (Array.isArray(botsData)) {
            // If azs_bots.json contains an array
            botsData.forEach((bot, index) => {
                if (bot.gc && usersData[bot.gc] && usersData[bot.gc].UID) {
                    const oldUI = bot.ui;
                    bot.ui = usersData[bot.gc].UID;
                    console.log(`Updated bot ${index}: ${bot.name || 'Unknown'} (GC: ${bot.gc})`);
                    console.log(`  Old UI: ${oldUI}`);
                    console.log(`  New UI: ${bot.ui}`);
                    updatedCount++;
                } else {
                    console.log(`No matching user found for GC: ${bot.gc} (Bot: ${bot.name || 'Unknown'})`);
                    notFoundCount++;
                }
            });
        } else {
            // If azs_bots.json contains an object with bot entries
            Object.keys(botsData).forEach(key => {
                const bot = botsData[key];
                if (bot.gc && usersData[bot.gc] && usersData[bot.gc].UID) {
                    const oldUI = bot.ui;
                    bot.ui = usersData[bot.gc].UID;
                    console.log(`Updated bot ${key}: ${bot.name || 'Unknown'} (GC: ${bot.gc})`);
                    console.log(`  Old UI: ${oldUI}`);
                    console.log(`  New UI: ${bot.ui}`);
                    updatedCount++;
                } else {
                    console.log(`No matching user found for GC: ${bot.gc} (Bot: ${bot.name || 'Unknown'})`);
                    notFoundCount++;
                }
            });
        }
        
        // Create backup of original file
        const backupPath = botsPath + '.backup.' + Date.now();
        fs.copyFileSync(botsPath, backupPath);
        console.log(`\nBackup created: ${backupPath}`);
        
        // Write updated data back to file
        fs.writeFileSync(botsPath, JSON.stringify(botsData, null, 2));
        console.log(`\nUpdated azs_bots.json successfully!`);
        
        // Print statistics
        console.log(`\n=== Statistics ===`);
        console.log(`Total bots processed: ${updatedCount + notFoundCount}`);
        console.log(`Successfully updated: ${updatedCount}`);
        console.log(`Not found in users.json: ${notFoundCount}`);
        
    } catch (error) {
        console.error('Error processing files:', error.message);
        
        if (error.code === 'ENOENT') {
            console.error('Make sure both users.json and azs_bots.json files exist in the same directory as this script.');
        } else if (error instanceof SyntaxError) {
            console.error('Invalid JSON format in one of the files. Please check the file syntax.');
        }
        
        process.exit(1);
    }
}

// Run the script
console.log('Starting bot UI update process...\n');
updateBotsWithUserUIDs();