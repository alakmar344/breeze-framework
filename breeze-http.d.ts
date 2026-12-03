import type {
  BreezeAPI,
  BreezeSignal,
  HttpCache as HttpCacheType,
  HttpClient,
  HttpClientConfig,
  HttpError,
  Resource,
  ResourceOptions
} from './breeze';

export const version: string;
export {
  HttpError,
  HttpClient,
  HttpClientConfig,
  Resource,
  ResourceOptions
};

export declare class HttpCache implements HttpCacheType {
  constructor(max?: number);
  readonly size: number;
  get(key: string): any;
  set(key: string, data: any, ttl: number, staleTtl?: number): void;
  delete(key: string): boolean;
  clear(): void;
  invalidate(matcher?: string | RegExp | ((key: string) => boolean)): void;
}

export declare function createClient(config?: HttpClientConfig): HttpClient;
export const http: HttpClient;
export declare function joinURL(base: string, path: string): string;
export declare function encodeQuery(params?: Record<string, any> | URLSearchParams | string | null, arrayFormat?: 'repeat' | 'bracket' | 'comma'): string;
export declare function withQuery(url: string, params?: Record<string, any> | URLSearchParams | string | null, arrayFormat?: 'repeat' | 'bracket' | 'comma'): string;
export declare function encodeBody(body: any): { body: any; contentType: string | null };
export declare function parseResponse(response: Response, responseType?: string): Promise<any>;
export declare function makeResource<T = any>(
  signalFactory: <S>(initial: S) => BreezeSignal<S>
): (
  fetcher: (ctx: { signal?: AbortSignal; refetch: () => Promise<void> }) => Promise<T>,
  options?: ResourceOptions<T>
) => Resource<T>;
export declare function installInto(breeze: BreezeAPI): BreezeAPI;

export interface BreezeHttpAPI {
  version: string;
  createClient: typeof createClient;
  http: HttpClient;
  HttpError: typeof HttpError;
  HttpCache: typeof HttpCache;
  encodeQuery: typeof encodeQuery;
  withQuery: typeof withQuery;
  joinURL: typeof joinURL;
  encodeBody: typeof encodeBody;
  parseResponse: typeof parseResponse;
  makeResource: typeof makeResource;
  installInto: typeof installInto;
}

declare const BreezeHttp: BreezeHttpAPI;
export default BreezeHttp;
