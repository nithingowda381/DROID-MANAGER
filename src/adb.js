const { spawn, exec } = require('child_process');
const util = require('util');
const execPromise = util.promisify(exec);

// Helper function to stream command output to WebSockets
function streamCommand(command, args, io) {
    return new Promise((resolve, reject) => {
        const cmdString = `${command} ${args.join(' ')}`;
        console.log(`Executing: ${cmdString}`);
        if(io) io.emit('log', { type: 'cmd', message: `> ${cmdString}` });

        const process = spawn(command, args, { shell: true });

        let fullOutput = '';
        let fullError = '';

        process.stdout.on('data', (data) => {
            const str = data.toString();
            fullOutput += str;
            if(io) io.emit('log', { type: 'stdout', message: str });
        });

        process.stderr.on('data', (data) => {
            const str = data.toString();
            fullError += str;
            if(io) io.emit('log', { type: 'stderr', message: str });
        });

        process.on('close', (code) => {
            if (code === 0) {
                resolve(fullOutput);
            } else {
                reject(new Error(`Command failed with code ${code}\n${fullError}`));
            }
        });
    });
}

async function getDevices() {
    try {
        const { stdout } = await execPromise('adb devices -l');
        const lines = stdout.split('\n').filter(line => line.trim() !== '' && !line.startsWith('List'));
        const devices = lines.map(line => {
            const parts = line.split(/\s+/);
            const id = parts[0];
            const state = parts[1];
            
            // Extract attributes like model, device, transport
            const attrs = {};
            for (let i = 2; i < parts.length; i++) {
                const [key, val] = parts[i].split(':');
                if (key && val) attrs[key] = val;
            }
            
            return { id, state, ...attrs };
        });
        return devices;
    } catch (err) {
        throw new Error('Failed to get ADB devices: ' + err.message);
    }
}

async function reboot(deviceId, mode) {
    let args = ['-s', deviceId, 'reboot'];
    if (mode && mode !== 'system') {
        args.push(mode);
    }
    const { stdout, stderr } = await execPromise(`adb ${args.join(' ')}`);
    if (stderr) throw new Error(stderr);
    return stdout;
}

async function executeCommand(deviceId, commandStr) {
    const args = ['-s', deviceId, ...commandStr.split(' ')];
    const { stdout, stderr } = await execPromise(`adb ${args.join(' ')}`);
    return stdout || stderr;
}

async function installApk(deviceId, apkPath, io) {
    const args = ['-s', deviceId, 'install', apkPath];
    try {
        await streamCommand('adb', args, io);
        if(io) io.emit('log', { type: 'success', message: 'APK installed successfully.' });
    } catch (err) {
        if(io) io.emit('log', { type: 'error', message: `Install failed: ${err.message}` });
        throw err;
    }
}

async function sideload(deviceId, zipPath, io) {
    const args = ['-s', deviceId, 'sideload', zipPath];
    try {
        await streamCommand('adb', args, io);
        if(io) io.emit('log', { type: 'success', message: 'Sideload completed successfully.' });
    } catch (err) {
        if(io) io.emit('log', { type: 'error', message: `Sideload failed: ${err.message}` });
        throw err;
    }
}

module.exports = {
    getDevices,
    reboot,
    executeCommand,
    installApk,
    sideload,
    streamCommand // exported for push/pull if we add them later
};
