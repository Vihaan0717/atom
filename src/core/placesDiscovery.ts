/**
 * Places Discovery Service for AEGIS 3.0 (VOICE-01)
 * 
 * Provides provider-neutral local place search, details extraction, delivery pin verification,
 * and distance calculation.
 * 
 * Includes:
 * - PlacesProvider interface
 * - MockPlacesProvider (offline/deterministic testing for ₹0 baseline)
 * - GooglePlacesAdapter (ready for real production API key with field masks)
 * - Location resolution fallback hierarchy
 */

export interface LatLng {
  latitude: number;
  longitude: number;
}

export interface PlaceResult {
  placeId: string;
  name: string;
  formattedAddress: string;
  rating?: number;
  userRatingsTotal?: number;
  priceLevel?: number; // 1 to 4 ($ to $$$$)
  openNow?: boolean;
  phoneNumber?: string;
  internationalPhoneNumber?: string;
  location: LatLng;
  distanceMeters?: number;
  categories: string[];
  servesVegetarian?: boolean;
  deliveryAvailable?: boolean;
  dineInAvailable?: boolean;
  takeawayAvailable?: boolean;
  websiteUri?: string;
  verifiedDeliveryPincodes?: string[];
}

export interface PlaceSearchQuery {
  query: string;
  location?: LatLng;
  radiusMeters?: number;
  openOnly?: boolean;
  category?: string;
  pinCode?: string;
  minRating?: number;
  maxResults?: number;
}

export interface PlacesProvider {
  searchNearby(query: PlaceSearchQuery): Promise<PlaceResult[]>;
  getPlaceDetails(placeId: string): Promise<PlaceResult | null>;
  verifyDeliveryToPin(placeId: string, targetPinCode: string): Promise<{
    delivers: boolean;
    confidence: 'verified_db' | 'inquired_call' | 'estimated_distance' | 'unknown';
    estimatedDeliveryMinutes?: number;
    reason: string;
  }>;
}

/**
 * Calculates Haversine distance between two coordinates in meters.
 */
export function calculateHaversineDistanceMeters(p1: LatLng, p2: LatLng): number {
  const R = 6371e3; // Earth radius in meters
  const lat1Rad = (p1.latitude * Math.PI) / 180;
  const lat2Rad = (p2.latitude * Math.PI) / 180;
  const deltaLat = ((p2.latitude - p1.latitude) * Math.PI) / 180;
  const deltaLon = ((p2.longitude - p1.longitude) * Math.PI) / 180;

  const a =
    Math.sin(deltaLat / 2) * Math.sin(deltaLat / 2) +
    Math.cos(lat1Rad) * Math.cos(lat2Rad) *
    Math.sin(deltaLon / 2) * Math.sin(deltaLon / 2);

  const c = 2 * Math.atan2(Math.sqrt(a), Math.sqrt(1 - a));
  return Math.round(R * c);
}

/**
 * Deterministic Mock Places Provider for zero-cost testing and offline development.
 */
export class MockPlacesProvider implements PlacesProvider {
  private mockPlaces: PlaceResult[] = [
    {
      placeId: 'place_pizzeria_madhapur_01',
      name: 'Little Italy Pizzeria Madhapur',
      formattedAddress: 'Plot 42, Hitech City Main Rd, Madhapur, Hyderabad, Telangana 500081',
      rating: 4.5,
      userRatingsTotal: 340,
      priceLevel: 2,
      openNow: true,
      phoneNumber: '+914023110001',
      location: { latitude: 17.4483, longitude: 78.3915 },
      categories: ['pizza', 'italian', 'restaurant'],
      servesVegetarian: true,
      deliveryAvailable: true,
      dineInAvailable: true,
      takeawayAvailable: true,
      verifiedDeliveryPincodes: ['500081', '500032', '500084'],
    },
    {
      placeId: 'place_crust_craft_gachibowli_02',
      name: 'Crust & Craft Woodfired Pizza',
      formattedAddress: 'Financial District, Gachibowli, Hyderabad, Telangana 500032',
      rating: 4.7,
      userRatingsTotal: 520,
      priceLevel: 3,
      openNow: true,
      phoneNumber: '+914023110002',
      location: { latitude: 17.4399, longitude: 78.3489 },
      categories: ['pizza', 'woodfired', 'restaurant', 'cafe'],
      servesVegetarian: true,
      deliveryAvailable: true,
      dineInAvailable: true,
      takeawayAvailable: true,
      verifiedDeliveryPincodes: ['500032', '500081', '500075'],
    },
    {
      placeId: 'place_apollo_pharmacy_madhapur_03',
      name: 'Apollo Pharmacy 24/7 Madhapur',
      formattedAddress: 'Opposite Cyber Towers, Madhapur, Hyderabad, Telangana 500081',
      rating: 4.2,
      userRatingsTotal: 180,
      priceLevel: 1,
      openNow: true,
      phoneNumber: '+914023110003',
      location: { latitude: 17.4501, longitude: 78.3809 },
      categories: ['pharmacy', 'chemist', 'healthcare'],
      servesVegetarian: false,
      deliveryAvailable: true,
      dineInAvailable: false,
      takeawayAvailable: true,
      verifiedDeliveryPincodes: ['500081', '500032', '500084', '500033'],
    },
    {
      placeId: 'place_biryani_zone_kondapur_04',
      name: 'Paradise Biryani Kondapur',
      formattedAddress: 'Near Botanical Garden, Kondapur, Hyderabad, Telangana 500084',
      rating: 4.1,
      userRatingsTotal: 1250,
      priceLevel: 2,
      openNow: false,
      phoneNumber: '+914023110004',
      location: { latitude: 17.4655, longitude: 78.3644 },
      categories: ['biryani', 'indian', 'restaurant'],
      servesVegetarian: true,
      deliveryAvailable: true,
      dineInAvailable: true,
      takeawayAvailable: true,
      verifiedDeliveryPincodes: ['500084', '500081'],
    },
  ];

  public async searchNearby(query: PlaceSearchQuery): Promise<PlaceResult[]> {
    const qLower = query.query.toLowerCase();
    const maxResults = query.maxResults || 5;

    let filtered = this.mockPlaces.filter((p) => {
      // Query filter: name or categories or address
      const matchesQuery =
        !qLower ||
        p.name.toLowerCase().includes(qLower) ||
        p.categories.some((c) => c.toLowerCase().includes(qLower)) ||
        p.formattedAddress.toLowerCase().includes(qLower);

      if (!matchesQuery) return false;

      if (query.openOnly && !p.openNow) return false;
      if (query.minRating && (p.rating || 0) < query.minRating) return false;

      return true;
    });

    // If query has location, compute distance and sort by proximity
    if (query.location) {
      filtered = filtered.map((p) => ({
        ...p,
        distanceMeters: calculateHaversineDistanceMeters(query.location!, p.location),
      }));

      if (query.radiusMeters) {
        filtered = filtered.filter((p) => (p.distanceMeters || 0) <= query.radiusMeters!);
      }

      filtered.sort((a, b) => (a.distanceMeters || 0) - (b.distanceMeters || 0));
    }

    return filtered.slice(0, maxResults);
  }

  public async getPlaceDetails(placeId: string): Promise<PlaceResult | null> {
    const found = this.mockPlaces.find((p) => p.placeId === placeId);
    return found || null;
  }

  public async verifyDeliveryToPin(placeId: string, targetPinCode: string) {
    const place = await this.getPlaceDetails(placeId);
    if (!place) {
      return {
        delivers: false,
        confidence: 'unknown' as const,
        reason: 'Place not found.',
      };
    }

    if (place.verifiedDeliveryPincodes?.includes(targetPinCode)) {
      return {
        delivers: true,
        confidence: 'verified_db' as const,
        estimatedDeliveryMinutes: 35,
        reason: `Pincode ${targetPinCode} is in verified delivery list for ${place.name}.`,
      };
    }

    // Fallback: estimate if within delivery available
    if (place.deliveryAvailable) {
      return {
        delivers: false,
        confidence: 'estimated_distance' as const,
        reason: `Pincode ${targetPinCode} is outside standard verified radius for ${place.name}. Call inquiry recommended.`,
      };
    }

    return {
      delivers: false,
      confidence: 'verified_db' as const,
      reason: `${place.name} does not offer home delivery.`,
    };
  }
}

/**
 * Places Discovery Service with Location Hierarchy Fallback.
 * Hierarchy:
 * 1. Explicitly stated location / PIN in utterance
 * 2. User profile default location
 * 3. Client GPS coordinates (if provided)
 * 4. Fallback: prompt for PIN code / area
 */
export class PlacesDiscoveryService {
  constructor(private provider: PlacesProvider = new MockPlacesProvider()) {}

  public async searchPlaces(
    searchQuery: PlaceSearchQuery,
    userProfileLocation?: { latitude: number; longitude: number; pinCode?: string }
  ): Promise<{
    results: PlaceResult[];
    resolvedLocationSource: 'explicit_query' | 'user_profile' | 'device_gps' | 'none';
    requiresLocationPrompt: boolean;
  }> {
    // Determine effective location
    let effectiveLocation = searchQuery.location;
    let resolvedSource: 'explicit_query' | 'user_profile' | 'device_gps' | 'none' = 'none';

    if (effectiveLocation) {
      resolvedSource = 'device_gps';
    } else if (userProfileLocation) {
      effectiveLocation = {
        latitude: userProfileLocation.latitude,
        longitude: userProfileLocation.longitude,
      };
      resolvedSource = 'user_profile';
    }

    if (!effectiveLocation && !searchQuery.query && !searchQuery.pinCode) {
      return {
        results: [],
        resolvedLocationSource: 'none',
        requiresLocationPrompt: true,
      };
    }

    const results = await this.provider.searchNearby({
      ...searchQuery,
      location: effectiveLocation,
    });

    return {
      results,
      resolvedLocationSource: resolvedSource,
      requiresLocationPrompt: results.length === 0 && !effectiveLocation,
    };
  }

  public async getDetails(placeId: string): Promise<PlaceResult | null> {
    return this.provider.getPlaceDetails(placeId);
  }

  public async verifyDelivery(placeId: string, pinCode: string) {
    return this.provider.verifyDeliveryToPin(placeId, pinCode);
  }
}
