
import React, { useState, useEffect, useRef } from 'react';
import {
  View,
  Text,
  StyleSheet,
  TouchableOpacity,
  Alert,
  ActivityIndicator,
  Platform,
} from 'react-native';
import { Stack, Redirect } from 'expo-router';
import { SafeAreaView } from 'react-native-safe-area-context';
import * as Location from 'expo-location';
import { useAuth } from '@/contexts/AuthContext';
import { supabase, ClockEvent, Location as LocationType } from '@/lib/supabase';
import { colors } from '@/styles/commonStyles';
import { IconSymbol } from '@/components/IconSymbol';
import SetupGuide from '@/components/SetupGuide';

export default function HomeScreen() {
  const { user, loading: authLoading } = useAuth();
  const supabaseUrl = process.env.EXPO_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.EXPO_PUBLIC_SUPABASE_ANON_KEY;
  const [isClockedIn, setIsClockedIn] = useState(false);
  const [loading, setLoading] = useState(false);
  const [currentLocation, setCurrentLocation] = useState<Location.LocationObject | null>(null);
  const [locations, setLocations] = useState<LocationType[]>([]);
  const [lastEvent, setLastEvent] = useState<ClockEvent | null>(null);
  const channelRef = useRef<any>(null);

  useEffect(() => {
    if (user) {
      loadLocations();
      loadLastEvent();
      requestLocationPermission();
      subscribeToClockEvents();
    }

    return () => {
      if (channelRef.current) {
        supabase.removeChannel(channelRef.current);
        channelRef.current = null;
      }
    };
  }, [user]);

  const requestLocationPermission = async () => {
    try {
      const { status } = await Location.requestForegroundPermissionsAsync();
      if (status !== 'granted') {
        Alert.alert('Permission Denied', 'Location permission is required to clock in/out');
        return;
      }
      const location = await Location.getCurrentPositionAsync({});
      setCurrentLocation(location);
      console.log('Current location:', location.coords);
    } catch (error) {
      console.error('Error getting location:', error);
    }
  };

  const loadLocations = async () => {
    try {
      const { data, error } = await supabase
        .from('locations')
        .select('*')
        .order('created_at', { ascending: false });

      if (error) throw error;
      setLocations(data || []);
      console.log('Loaded locations:', data?.length);
    } catch (error) {
      console.error('Error loading locations:', error);
    }
  };

  const loadLastEvent = async () => {
    try {
      const { data, error } = await supabase
        .from('clock_events')
        .select('*')
        .eq('user_id', user?.id)
        .order('created_at', { ascending: false })
        .limit(1)
        .single();

      if (error && error.code !== 'PGRST116') throw error;
      
      if (data) {
        setLastEvent(data);
        setIsClockedIn(data.event_type === 'clock_in');
        console.log('Last event:', data.event_type);
      }
    } catch (error) {
      console.error('Error loading last event:', error);
    }
  };

  const subscribeToClockEvents = async () => {
    if (channelRef.current?.state === 'subscribed') return;

    const channel = supabase.channel('clock_events:all', {
      config: { private: true },
    });
    channelRef.current = channel;

    await supabase.realtime.setAuth(supabase.auth.session()?.access_token || null);

    channel
      .on('broadcast', { event: 'INSERT' }, (payload) => {
        console.log('Received clock event:', payload);
        const event = payload.payload as ClockEvent;
        
        // Show notification for other users' events
        if (event.user_id !== user?.id) {
          Alert.alert(
            'Clock Event',
            `${event.user_name} clocked ${event.event_type === 'clock_in' ? 'in' : 'out'} at ${event.location_name}`,
            [{ text: 'OK' }]
          );
        }
      })
      .subscribe((status) => {
        console.log('Subscription status:', status);
      });
  };

  const calculateDistance = (lat1: number, lon1: number, lat2: number, lon2: number): number => {
    const R = 6371e3; // Earth's radius in meters
    const φ1 = (lat1 * Math.PI) / 180;
    const φ2 = (lat2 * Math.PI) / 180;
    const Δφ = ((lat2 - lat1) * Math.PI) / 180;
    const Δλ = ((lon2 - lon1) * Math.PI) / 180;

    const a =
      Math.sin(Δφ / 2) * Math.sin(Δφ / 2) +
      Math.cos(φ1) * Math.cos(φ2) * Math.sin(Δλ / 2) * Math.sin(Δλ / 2);
    const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));

    return R * c;
  };

  const findNearestLocation = (): LocationType | null => {
    if (!currentLocation || locations.length === 0) return null;

    let nearest: LocationType | null = null;
    let minDistance = Infinity;

    for (const loc of locations) {
      const distance = calculateDistance(
        currentLocation.coords.latitude,
        currentLocation.coords.longitude,
        loc.latitude,
        loc.longitude
      );

      if (distance < minDistance && distance <= loc.radius) {
        minDistance = distance;
        nearest = loc;
      }
    }

    return nearest;
  };

  const handleClockInOut = async () => {
    if (!currentLocation) {
      Alert.alert('Error', 'Unable to get your location. Please try again.');
      return;
    }

    const nearestLocation = findNearestLocation();
    if (!nearestLocation) {
      Alert.alert(
        'Location Error',
        'You are not within range of any registered location. Please move closer to a valid location.'
      );
      return;
    }

    setLoading(true);
    try {
      // Get user profile for name
      const { data: profile } = await supabase
        .from('profiles')
        .select('full_name')
        .eq('id', user?.id)
        .single();

      const eventType = isClockedIn ? 'clock_out' : 'clock_in';
      const userName = profile?.full_name || user?.email || 'Unknown User';

      const { data, error } = await supabase.from('clock_events').insert([
        {
          user_id: user?.id,
          user_name: userName,
          location_id: nearestLocation.id,
          location_name: nearestLocation.name,
          event_type: eventType,
          latitude: currentLocation.coords.latitude,
          longitude: currentLocation.coords.longitude,
        },
      ]).select().single();

      if (error) throw error;

      setIsClockedIn(!isClockedIn);
      setLastEvent(data);
      
      Alert.alert(
        'Success',
        `Successfully clocked ${eventType === 'clock_in' ? 'in' : 'out'} at ${nearestLocation.name}`
      );
    } catch (error: any) {
      console.error('Error clocking in/out:', error);
      Alert.alert('Error', error.message || 'Failed to clock in/out');
    } finally {
      setLoading(false);
    }
  };

  // Check if Supabase is configured
  if (!supabaseUrl || !supabaseKey) {
    return (
      <>
        {Platform.OS === 'ios' && (
          <Stack.Screen
            options={{
              title: 'Setup Required',
            }}
          />
        )}
        <SetupGuide />
      </>
    );
  }

  if (authLoading) {
    return (
      <View style={styles.loadingContainer}>
        <ActivityIndicator size="large" color={colors.primary} />
      </View>
    );
  }

  if (!user) {
    return <Redirect href="/auth" />;
  }

  const nearestLocation = findNearestLocation();

  return (
    <>
      {Platform.OS === 'ios' && (
        <Stack.Screen
          options={{
            title: 'Clock In/Out',
            headerLargeTitle: true,
          }}
        />
      )}
      <SafeAreaView style={styles.container}>
        <View style={styles.content}>
          <View style={styles.statusCard}>
            <View style={[styles.statusIndicator, isClockedIn && styles.statusIndicatorActive]} />
            <Text style={styles.statusText}>
              {isClockedIn ? 'Clocked In' : 'Clocked Out'}
            </Text>
          </View>

          {lastEvent && (
            <View style={styles.infoCard}>
              <Text style={styles.infoLabel}>Last Action</Text>
              <Text style={styles.infoValue}>
                {lastEvent.event_type === 'clock_in' ? 'Clocked In' : 'Clocked Out'}
              </Text>
              <Text style={styles.infoSubtext}>
                {lastEvent.location_name} • {new Date(lastEvent.created_at).toLocaleString()}
              </Text>
            </View>
          )}

          {currentLocation && (
            <View style={styles.infoCard}>
              <Text style={styles.infoLabel}>Current Location</Text>
              {nearestLocation ? (
                <>
                  <Text style={styles.infoValue}>{nearestLocation.name}</Text>
                  <Text style={styles.infoSubtext}>Within range ✓</Text>
                </>
              ) : (
                <Text style={styles.infoSubtext}>Not near any registered location</Text>
              )}
            </View>
          )}

          <TouchableOpacity
            style={[
              styles.clockButton,
              isClockedIn ? styles.clockButtonOut : styles.clockButtonIn,
              loading && styles.clockButtonDisabled,
            ]}
            onPress={handleClockInOut}
            disabled={loading}
          >
            {loading ? (
              <ActivityIndicator size="large" color="#ffffff" />
            ) : (
              <>
                <IconSymbol
                  name={isClockedIn ? 'clock.badge.xmark' : 'clock.badge.checkmark'}
                  size={48}
                  color="#ffffff"
                />
                <Text style={styles.clockButtonText}>
                  {isClockedIn ? 'Clock Out' : 'Clock In'}
                </Text>
              </>
            )}
          </TouchableOpacity>

          <Text style={styles.helpText}>
            {nearestLocation
              ? `Tap to ${isClockedIn ? 'clock out' : 'clock in'} at ${nearestLocation.name}`
              : 'Move closer to a registered location to clock in/out'}
          </Text>
        </View>
      </SafeAreaView>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    flex: 1,
    backgroundColor: colors.background,
  },
  loadingContainer: {
    flex: 1,
    justifyContent: 'center',
    alignItems: 'center',
    backgroundColor: colors.background,
  },
  content: {
    flex: 1,
    padding: 20,
    alignItems: 'center',
    justifyContent: 'center',
  },
  statusCard: {
    flexDirection: 'row',
    alignItems: 'center',
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 20,
    marginBottom: 24,
    width: '100%',
    maxWidth: 400,
    boxShadow: '0px 2px 8px rgba(0, 0, 0, 0.1)',
    elevation: 3,
  },
  statusIndicator: {
    width: 16,
    height: 16,
    borderRadius: 8,
    backgroundColor: colors.secondary,
    marginRight: 12,
  },
  statusIndicatorActive: {
    backgroundColor: colors.accent,
  },
  statusText: {
    fontSize: 20,
    fontWeight: '600',
    color: colors.text,
  },
  infoCard: {
    backgroundColor: colors.card,
    borderRadius: 12,
    padding: 16,
    marginBottom: 16,
    width: '100%',
    maxWidth: 400,
    boxShadow: '0px 2px 4px rgba(0, 0, 0, 0.1)',
    elevation: 2,
  },
  infoLabel: {
    fontSize: 14,
    color: colors.textSecondary,
    marginBottom: 4,
  },
  infoValue: {
    fontSize: 18,
    fontWeight: '600',
    color: colors.text,
    marginBottom: 4,
  },
  infoSubtext: {
    fontSize: 14,
    color: colors.textSecondary,
  },
  clockButton: {
    width: 200,
    height: 200,
    borderRadius: 100,
    justifyContent: 'center',
    alignItems: 'center',
    marginTop: 32,
    marginBottom: 16,
    boxShadow: '0px 4px 12px rgba(0, 0, 0, 0.2)',
    elevation: 5,
  },
  clockButtonIn: {
    backgroundColor: colors.accent,
  },
  clockButtonOut: {
    backgroundColor: colors.error,
  },
  clockButtonDisabled: {
    opacity: 0.6,
  },
  clockButtonText: {
    color: '#ffffff',
    fontSize: 20,
    fontWeight: 'bold',
    marginTop: 8,
  },
  helpText: {
    fontSize: 14,
    color: colors.textSecondary,
    textAlign: 'center',
    maxWidth: 300,
  },
});
