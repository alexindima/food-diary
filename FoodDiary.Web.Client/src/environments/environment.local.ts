import type { AppConfig } from '../app/types/app.data';
import { environment as development } from './environment.development';
import { environment as task } from './environment.task';

// Both browsers use the API on their own origin. Keep the desktop admin SSO target.
export const environment: AppConfig = { ...development, apiUrls: task.apiUrls };
