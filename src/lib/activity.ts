import type { SupabaseClient } from '@supabase/supabase-js';
import type { Database, Json } from '@/types/database';
import type { ActivityEntityType, ActivityEventType } from '@/types/domain';

export interface RecordActivityEventInput {
  squadId: string;
  actorId: string;
  eventType: ActivityEventType;
  entityType: ActivityEntityType;
  entityId: string;
  metadata?: Record<string, Json | undefined>;
}

export async function recordActivityEvent(
  supabase: SupabaseClient<Database>,
  input: RecordActivityEventInput,
): Promise<{ error: Error | null }> {
  const cleanMetadata: Record<string, Json> = {};
  if (input.metadata) {
    for (const [key, value] of Object.entries(input.metadata)) {
      if (value !== undefined) {
        cleanMetadata[key] = value;
      }
    }
  }

  const { error } = await supabase.from('activity_events').insert({
    squad_id: input.squadId,
    actor_id: input.actorId,
    event_type: input.eventType,
    entity_type: input.entityType,
    entity_id: input.entityId,
    metadata: cleanMetadata,
  });

  if (error) {
    return { error: new Error(error.message) };
  }
  return { error: null };
}
