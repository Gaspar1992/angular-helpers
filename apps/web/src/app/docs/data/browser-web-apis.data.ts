import type { ServiceDoc } from '../models/doc-meta.model';
import { BROWSER_WEB_APIS_MEDIA_DEVICE_SERVICES } from './browser-web-apis/media-device.data';
import { BROWSER_WEB_APIS_NETWORK_SERVICES } from './browser-web-apis/network.data';
import { BROWSER_WEB_APIS_OBSERVER_SERVICES } from './browser-web-apis/observer.data';
import { BROWSER_WEB_APIS_SECURITY_SERVICES } from './browser-web-apis/security.data';
import { BROWSER_WEB_APIS_STORAGE_IO_SERVICES } from './browser-web-apis/storage-io.data';
import { BROWSER_WEB_APIS_SYSTEM_SERVICES } from './browser-web-apis/system.data';
import { BROWSER_WEB_APIS_WORKER_COMPUTE_SERVICES } from './browser-web-apis/worker-compute.data';

export const BROWSER_WEB_APIS_SERVICES: ServiceDoc[] = [
  ...BROWSER_WEB_APIS_STORAGE_IO_SERVICES,
  ...BROWSER_WEB_APIS_NETWORK_SERVICES,
  ...BROWSER_WEB_APIS_SECURITY_SERVICES,
  ...BROWSER_WEB_APIS_MEDIA_DEVICE_SERVICES,
  ...BROWSER_WEB_APIS_SYSTEM_SERVICES,
  ...BROWSER_WEB_APIS_WORKER_COMPUTE_SERVICES,
  ...BROWSER_WEB_APIS_OBSERVER_SERVICES,
];
