/**
 * apps/mobile/src/lib/helpTopics.ts
 *
 * Thin typed Mobile re-export shim for @dressapp/api-client HelpCatalog (ADR-0021).
 */
import * as shared from '@dressapp/api-client';

export type HelpTopicGroupId =
  | 'getting-started'
  | 'your-closet'
  | 'styling-planning'
  | 'shopping-community'
  | 'experts-plans'
  | 'guides-support';

export interface HelpTopicGroup {
  id: HelpTopicGroupId;
  labelKey: string;
  defaultLabel: string;
}

export interface HelpTopic {
  id: string;
  group: HelpTopicGroupId;
  labelKey: string;
  defaultLabel: string;
  iconName: string;
  wiki: string;
  routeNames?: string[];
}

export const HELP_TOPIC_GROUPS = shared.HELP_TOPIC_GROUPS as HelpTopicGroup[];
export const HELP_TOPICS = shared.HELP_TOPICS as HelpTopic[];
export const mapRouteToTopic = (routeName?: string): string => shared.mapRouteToTopic(routeName);
