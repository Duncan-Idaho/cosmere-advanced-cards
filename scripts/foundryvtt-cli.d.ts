// Le paquet ne publie pas de types : seule la fonction utilisée par vite.config.ts.
declare module '@foundryvtt/foundryvtt-cli' {
  export function compilePack(source: string, destination: string): Promise<void>;
}
