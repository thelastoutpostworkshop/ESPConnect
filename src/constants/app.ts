import { version as packageVersion } from '../../package.json';

export const APP_VERSION = packageVersion;
export const PROJECT_URL = 'https://github.com/thelastoutpostworkshop/ESPConnect';
export const TUTORIAL_URL = 'https://youtu.be/-nhDKzBxHiI';

export const APP_IMAGE_HEADER_MAGIC = 0xe9;
export const APP_DESCRIPTOR_MAGIC = 0xabcd5432;
export const APP_DESCRIPTOR_LENGTH = 0x100;
export const APP_SCAN_LENGTH = 0x10000; // 64 KB
export const OTA_SELECT_ENTRY_SIZE = 32;
export const OTA_SELECT_SECTOR_SIZE = 0x1000; // 4096

export const asciiDecoder = new TextDecoder('utf-8');
