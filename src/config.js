// Supabase connection of the online duel (Realtime broadcast only: no table is read or written).
// The anon / public key is meant to be embedded in client apps: it is safe to ship and commit.
// NEVER put a service_role key here.
export const config = {
  supabaseUrl: 'https://hnftwdrnoyxhwrxkunep.supabase.co',
  supabaseAnonKey: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6ImhuZnR3ZHJub3l4aHdyeGt1bmVwIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODIzMTExMDYsImV4cCI6MjA5Nzg4NzEwNn0.WmWytH5wstZsDfix-ErUD0mwBE-uDZqddyEx_L59h-w',
  channelPrefix: 'hand-duel-',
};
