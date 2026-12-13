declare global {
  interface ImportMetaEnv {
    readonly VITE_API_BASE?: string;
  }
}

export interface CoreRuntime {
  apiBase: string;
  debug: boolean;
}

export function bootstrap(): CoreRuntime {
  return {
    apiBase: import.meta.env.VITE_API_BASE ?? '',
    debug: import.meta.env.DEV,
  };
}
