import { PutObjectCommand, DeleteObjectCommand } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import r2Client from '../config/r2.js';
import dotenv from 'dotenv';

dotenv.config();

class StorageService {
    constructor() {
        this.bucketName = process.env.R2_BUCKET_NAME;
        this.publicDomain = process.env.R2_PUBLIC_DOMAIN;
        this.r2Enabled = this.verifyConfig();
    }

    verifyConfig() {
        const missing = [];

        if (!process.env.R2_ACCOUNT_ID) missing.push('R2_ACCOUNT_ID');
        if (!process.env.R2_ACCESS_KEY_ID) missing.push('R2_ACCESS_KEY_ID');
        if (!process.env.R2_SECRET_ACCESS_KEY) missing.push('R2_SECRET_ACCESS_KEY');
        if (!this.bucketName) missing.push('R2_BUCKET_NAME');

        if (missing.length > 0) {
            console.warn(
                `R2 not configured. Upload features disabled. Missing: ${missing.join(', ')}`
            );
            return false;
        }

        return true;
    }

    /**
     * Generates a presigned URL for uploading a file directly to R2.
     */
    async getPresignedUploadUrl(key, contentType) {
        if (!this.r2Enabled) {
            throw new Error('Cloudflare R2 storage is not configured');
        }

        const command = new PutObjectCommand({
            Bucket: this.bucketName,
            Key: key,
            ContentType: contentType,
        });

        const uploadUrl = await getSignedUrl(r2Client, command, {
            expiresIn: 3600,
        });

        const publicUrl = `${this.publicDomain}/${key}`;

        return {
            uploadUrl,
            publicUrl,
        };
    }

    /**
     * Deletes a file from R2 bucket.
     */
    async deleteFile(key) {
        if (!this.r2Enabled) {
            console.warn('R2 not configured. Skipping file deletion.');
            return;
        }

        const command = new DeleteObjectCommand({
            Bucket: this.bucketName,
            Key: key,
        });

        await r2Client.send(command);
    }

    /**
     * Returns public URL for a file.
     */
    getPublicUrl(key) {
        if (!this.publicDomain) {
            return null;
        }

        return `${this.publicDomain}/${key}`;
    }

    /**
     * Check if R2 is available.
     */
    isConfigured() {
        return this.r2Enabled;
    }
}

export default new StorageService();
