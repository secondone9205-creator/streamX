import { apiRequest } from './api.js';

export const authService = {
    async register(email, password, name) {
        const data = await apiRequest('/auth/register', {
            method: 'POST',
            body: { email, password, name },
        });
        if (data.token) {
            localStorage.setItem('streamx_token', data.token);
            localStorage.setItem('streamx_user', JSON.stringify(data.user));
        }
        return data;
    },

    async login(email, password) {
        const data = await apiRequest('/auth/login', {
            method: 'POST',
            body: { email, password },
        });
        if (data.token) {
            localStorage.setItem('streamx_token', data.token);
            localStorage.setItem('streamx_user', JSON.stringify(data.user));
        }
        return data;
    },

    async getProfile() {
        return await apiRequest('/auth/profile');
    },

    logout() {
        localStorage.removeItem('streamx_token');
        localStorage.removeItem('streamx_user');
    },

    getToken() {
        return localStorage.getItem('streamx_token');
    },

    getCurrentUser() {
        return JSON.parse(localStorage.getItem('streamx_user'));
    }
};
