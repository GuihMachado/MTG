export interface PublicAuthUser {
    id: number;
    name: string;
    email: string;
}

/** Login completo: sessão de 8h. */
export interface Login {
    token: string;
    user: PublicAuthUser;
}

/** Login com o PIN temporário do email: falta criar o PIN próprio. */
export interface PinSetupRequired {
    mustSetPin: true;
    setupToken: string;
    user: PublicAuthUser;
}
