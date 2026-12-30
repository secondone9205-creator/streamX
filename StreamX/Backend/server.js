import express from 'express';
import cors from 'cors';
import dotenv from 'dotenv';
import prisma from './src/config/db.js';
import { connectRedis, disconnectRedis } from './src/config/redis.js';
import authRoutes from './src/routes/authRoutes.js';
import videoRoutes from './src/routes/videoRoutes.js';
import userRoutes from './src/routes/userRoutes.js';

dotenv.config();

const app = express();
const PORT = process.env.PORT || 5000;
const normalizeOrigin = (value) => {
    try {
        return new URL(value.trim()).origin;
    } catch {
        return '';
    }
};
const allowedOrigins = new Set([
    'http://localhost:3000',
    'http://localhost:5173',
    'https://stream0x.vercel.app',
    'https://stream-x-nu.vercel.app',
    ...(process.env.CORS_ORIGINS || '')
        .split(',')
        .map(normalizeOrigin)
        .filter(Boolean),
]);

const corsOptions = {
    origin: (origin, callback) => {
        const normalizedOrigin = origin ? normalizeOrigin(origin) : '';
        if (!origin || allowedOrigins.has(normalizedOrigin)) return callback(null, true);
        console.warn(`[CORS] Blocked origin: ${origin}`);
        return callback(new Error('Origin is not allowed by CORS'));
    },
    credentials: true,
    methods: ['GET', 'HEAD', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Authorization', 'Content-Type'],
    optionsSuccessStatus: 204,
};

app.use(cors(corsOptions));
app.options('*', cors(corsOptions));

app.use(express.json());

// Health Check
app.get('/health', async (req, res) => {
    try {
        await prisma.$connect();
        res.json({ status: 'ok', database: 'connected' });
    } catch (error) {
        res.status(503).json({ status: 'error', database: 'disconnected', error: error.message });
    }
});

// Routes
app.use('/api/auth', authRoutes);
app.use('/api/videos', videoRoutes);
app.use('/api/user', userRoutes);

// Global 404 Handler
app.use((req, res) => {
    res.status(404).json({ message: 'Route not found' });
});

// Global Error Handler
app.use((err, req, res, next) => {
    console.error(`[Global Error] ${err.stack}`);
    const statusCode = err.status || 500;
    const message = err.message || 'An unexpected error occurred on the server';

    const payload = { message };
    if (process.env.NODE_ENV === 'development') {
        payload.error = err.stack;
    }

    res.status(statusCode).json(payload);
});

const startServer = async () => {
    await connectRedis();

    const server = app.listen(PORT, () => {
    console.log(`🚀 StreamX Backend running on port ${PORT}`);
}).on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
        console.error(`\n❌ Port ${PORT} is already in use.`);
        console.error('   Another backend is already running, or a stale process is holding the port.');
        console.error('\n   Fix (PowerShell):');
        console.error('     npm run dev:fresh');
        console.error('   Or manually:');
        console.error(`     netstat -ano | findstr :${PORT}`);
        console.error('     taskkill /PID <pid> /F');
        console.error('     npm run dev\n');
        process.exit(1);
    }

    console.error('[Server Error]', error);
    process.exit(1);
    });

    const shutdown = async () => {
        server.close(async () => {
            await disconnectRedis();
            await prisma.$disconnect();
            process.exit(0);
        });
    };

    process.once('SIGINT', shutdown);
    process.once('SIGTERM', shutdown);
};

startServer();
