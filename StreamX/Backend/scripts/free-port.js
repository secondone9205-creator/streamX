import { execSync } from 'node:child_process';

const port = process.argv[2] || '5000';

const freePortWindows = (targetPort) => {
    try {
        const output = execSync(`netstat -ano | findstr :${targetPort}`, { encoding: 'utf8' });
        const pids = new Set();

        output.split('\n').forEach((line) => {
            if (!line.includes('LISTENING')) return;
            const parts = line.trim().split(/\s+/);
            const pid = parts[parts.length - 1];
            if (pid && pid !== '0') pids.add(pid);
        });

        if (pids.size === 0) {
            console.log(`Port ${targetPort} is already free.`);
            return;
        }

        pids.forEach((pid) => {
            execSync(`taskkill /PID ${pid} /F`, { stdio: 'ignore' });
            console.log(`Freed port ${targetPort} (PID ${pid})`);
        });
    } catch {
        console.log(`Port ${targetPort} is already free.`);
    }
};

const freePortUnix = (targetPort) => {
    try {
        const output = execSync(`lsof -ti tcp:${targetPort}`, { encoding: 'utf8' }).trim();
        if (!output) {
            console.log(`Port ${targetPort} is already free.`);
            return;
        }

        output.split('\n').filter(Boolean).forEach((pid) => {
            execSync(`kill -9 ${pid}`, { stdio: 'ignore' });
            console.log(`Freed port ${targetPort} (PID ${pid})`);
        });
    } catch {
        console.log(`Port ${targetPort} is already free.`);
    }
};

if (process.platform === 'win32') {
    freePortWindows(port);
} else {
    freePortUnix(port);
}
