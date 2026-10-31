import dotenv from 'dotenv';

dotenv.config();

export const AUTH_CONFIG = {
    JWT_SECRET: process.env.JWT_SECRET || 'default_secret_key',
    TOKEN_EXPIRY: '7d',
};
