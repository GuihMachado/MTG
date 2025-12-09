export interface Login {
    token: string;
    user: {
        id: number;
        name: string;
        email: string;
    };
}