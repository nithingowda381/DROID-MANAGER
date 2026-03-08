const { spawn, exec } = require('child_process');
const util = require('util');
const execPromise = util.promisify(exec);
// Reuse the streaming helper from adb module for consistency (or duplicate it here to keep them independent)
const { streamCommand } = require('./adb');

async function getDevices() {
    try {
        const { stdout } = await execPromise('fastboot devices');
        const lines = stdout.split('\n').filter(line => line.trim() !== '');
        const devices = lines.map(line => {
            const parts = line.split(/\s+/);
            return { id: parts[0], state: parts[1] };
        });
        return devices;
    } catch (err) {
        throw new Error('Failed to get Fastboot devices: ' + err.message);
    }
}

async function reboot(deviceId) {
    const { stdout, stderr } = await execPromise(`fastboot -s ${deviceId} reboot`);
    return stdout || stderr;
}

async function flashImage(deviceId, partition, imagePath, io) {
    const args = ['-s', deviceId, 'flash', partition, imagePath];
    try {
        await streamCommand('fastboot', args, io);
        if(io) io.emit('log', { type: 'success', message: `Partition ${partition} flashed successfully.` });
    } catch (err) {
        if(io) io.emit('log', { type: 'error', message: `Flash failed: ${err.message}` });
        throw err;
    }
}

async function unlockBootloader(deviceId, io) {
    const args = ['-s', deviceId, 'flashing', 'unlock'];
    try {
        await streamCommand('fastboot', args, io);
        if(io) io.emit('log', { type: 'warning', message: 'Unlock command sent. Check device screen to confirm!' });
    } catch (err) {
        if(io) io.emit('log', { type: 'error', message: `Unlock failed: ${err.message}` });
        throw err;
    }
}

async function executeCommand(deviceId, commandStr) {
    const args = ['-s', deviceId, ...commandStr.split(' ')];
    const { stdout, stderr } = await execPromise(`fastboot ${args.join(' ')}`);
    return stdout || stderr;
}


module.exports = {
    getDevices,
    reboot,
    flashImage,
    unlockBootloader,
    executeCommand
};
