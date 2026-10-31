const API_URL = import.meta.env.VITE_API_URL
    ? `${import.meta.env.VITE_API_URL.replace(/\/$/, '')}/api`
    : '/api';

export const apiRequest = async (endpoint, { method = 'GET', body = null, appendToken = true, silent = false } = {}) => {
    const token = localStorage.getItem('streamx_token');
    const headers = {
        'Content-Type': 'application/json',
    };

    if (appendToken && token) {
        headers['Authorization'] = `Bearer ${token}`;
    }

    const config = {
        method,
        headers,
    };

    if (body) {
        config.body = JSON.stringify(body);
    }

    try {
        const response = await fetch(`${API_URL}${endpoint}`, config);

        const text = await response.text();

        let data;

        try {
            data = JSON.parse(text);
        } catch (err) {
            console.error('Non-JSON response:', text);
            throw err;
        }

        if (!response.ok) {
            if (response.status === 401 && method === 'GET' && (endpoint === '/user/watchlist' || endpoint === '/user/continue-watching')) {
                return [];
            }
            throw new Error(data.message || 'API Request failed');
        }

        return data;
    } catch (error) {
        if (!silent) {
            console.error(`[API Error] ${endpoint}:`, error);
        }
        throw error;
    }
};
