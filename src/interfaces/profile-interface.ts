/** Campos que o próprio usuário pode alterar no seu perfil. */
export interface ProfileUpdate {
    name?: string;
    email?: string;
    /** Data URL da imagem; `null` remove o ícone. */
    avatar?: string | null;
}

/** Usuário como o front o consome — nunca inclui o hash da senha. */
export interface PublicUser {
    id: number;
    name: string;
    email: string;
    avatar: string | null;
    isActive: boolean;
}
