
import { createClient } from '@supabase/supabase-js';
import AsyncStorage from '@react-native-async-storage/async-storage';

/**
 * SETUP INSTRUCTIONS:
 * 
 * 1. Enable Supabase in Natively by clicking the Supabase button
 * 2. Create a new Supabase project at https://supabase.com if you don't have one
 * 3. In your Supabase project, go to SQL Editor and run the database setup script
 *    (see the database setup SQL in the implementation plan above)
 * 4. Get your project URL and anon key from Project Settings > API
 * 5. Add them to your .env file or Natively environment variables:
 *    - EXPO_PUBLIC_SUPABASE_URL
 *    - EXPO_PUBLIC_SUPABASE_ANON_KEY
 */

// These will be set by the user when they enable Supabase
const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL || '';
const supabaseAnonKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY || '';

export const supabase = createClient(supabaseUrl, supabaseAnonKey, {
  auth: {
    storage: AsyncStorage,
    autoRefreshToken: true,
    persistSession: true,
    detectSessionInUrl: false,
  },
});

export type ClockEvent = {
  id: string;
  user_id: string;
  user_name: string;
  location_id: string;
  location_name: string;
  event_type: 'clock_in' | 'clock_out';
  latitude: number;
  longitude: number;
  created_at: string;
};

export type Location = {
  id: string;
  name: string;
  latitude: number;
  longitude: number;
  radius: number;
  created_at: string;
};

export type Profile = {
  id: string;
  full_name: string;
  created_at: string;
};
