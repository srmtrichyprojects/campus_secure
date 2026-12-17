// Client Biometric Fallback (disabled until real enrolled client profiles are loaded)

export interface BiometricProfile {
  name?: 'Sur' | 'Mon' | 'Mith' | 'Thiru';
  template: number[];
  colorZones: number[];
}

export const TRAINED_PROFILES: Record<string, BiometricProfile> = {};

export interface MatchEvaluation {
  matchedName: 'Sur' | 'Mon' | 'Mith' | 'Thiru' | null;
  confidence: number;
  allScores: Record<string, number>;
  isRecognized: boolean;
}

/**
 * Evaluates a probe image / canvas when client-side profiles exist.
 * Returns unrecognized when TRAINED_PROFILES is empty so backend DB matching is authoritative.
 */
export function evaluateBiometrics(canvas: HTMLCanvasElement): MatchEvaluation {
  const w = canvas.width;
  const h = canvas.height;
  const profileEntries = Object.entries(TRAINED_PROFILES);
  if (!w || !h || profileEntries.length === 0) {
    return {
      matchedName: null,
      confidence: 0,
      allScores: {},
      isRecognized: false,
    };
  }

  return {
    matchedName: null,
    confidence: 0,
    allScores: {},
    isRecognized: false,
  };
}
