export interface User {
    id: number;
    name: string;
    email: string;
}

export interface SharedProps {
    [key: string]: unknown;
    auth: { user: User | null; automatic: boolean };
}

export interface CaptureBatch {
    id: number;
    user_id: number;
    expected_photos: number | null;
    done_at: string | null;
    completed_at: string | null;
    ready_for_cataloging_at: string | null;
    created_at: string;
    updated_at: string;
    photos_count?: number;
}

export interface Photo {
    id: number;
    capture_batch_id: number;
    client_key: string;
    position: number;
    content_type: string;
    byte_size: number;
    created_at: string;
    updated_at: string;
}
