import {
  isTradingProduct as baseIsTradingProduct,
  isPureTradingOrder,
  hasManufacturingItems,
} from '../../common/utils/trading-product.util';

// ── High-Precision Delivery Locality & Postal Pincode Resolution Engine ──
export interface DeliveryLocationInfo {
  locality: string;
  pincode: string;
  city: string;
  zone: string;
  formattedLocation: string;
}

const KNOWN_LOCALITIES: Array<{ match: string; locality: string; pincode: string; city: string; zone: string }> = [
  { match: 'KALUPUR', locality: 'Kalupur', pincode: '380002', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'NIKOL', locality: 'Nikol', pincode: '382350', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'NARODA', locality: 'Naroda', pincode: '382330', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'VATVA', locality: 'Vatva', pincode: '382445', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'RAIYA ROAD', locality: 'Raiya Road', pincode: '360007', city: 'Rajkot', zone: 'Rest of Gujarat' },
  { match: 'TANKARA', locality: 'Tankara', pincode: '363650', city: 'Morbi', zone: 'Rest of Gujarat' },
  { match: 'VASTRAPUR', locality: 'Vastrapur', pincode: '380015', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'GOTA', locality: 'Gota', pincode: '380060', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'BAPUNAGAR', locality: 'Bapunagar', pincode: '380024', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'ODHAV', locality: 'Odhav', pincode: '382415', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'SHILAJ', locality: 'Shilaj', pincode: '380059', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'MANINAGAR', locality: 'Maninagar', pincode: '380008', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'SIMADA', locality: 'Simada Village', pincode: '395006', city: 'Surat', zone: 'Rest of Gujarat' },
  { match: 'PDPU ROAD', locality: 'PDPU Road', pincode: '382426', city: 'Gandhinagar', zone: 'Rest of Gujarat' },
  { match: 'GOKULNAGAR', locality: 'Gokulnagar', pincode: '361004', city: 'Jamnagar', zone: 'Rest of Gujarat' },
  { match: 'AMBLI', locality: 'Ambli Bopal', pincode: '380058', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'BOPAL', locality: 'Ambli Bopal', pincode: '380058', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'KHAMBHALIA', locality: 'Khambhalia', pincode: '361305', city: 'Devbhumi Dwarka', zone: 'Rest of Gujarat' },
  { match: 'MOTI KHAVDI', locality: 'Moti Khavdi', pincode: '361140', city: 'Jamnagar', zone: 'Rest of Gujarat' },
  { match: 'VESU', locality: 'Vesu', pincode: '380001', city: 'Surat', zone: 'Rest of Gujarat' },
  { match: 'EMBUDOSS', locality: 'Embudoss Street', pincode: '600001', city: 'Chennai', zone: 'South India' },
  { match: 'CITY MARKET', locality: 'City Market / NR Road', pincode: '560002', city: 'Bengaluru', zone: 'South India' },
  { match: 'NR ROAD', locality: 'City Market / NR Road', pincode: '560002', city: 'Bengaluru', zone: 'South India' },
  { match: 'SANAND', locality: 'Sanand GIDC', pincode: '382110', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'CHANGODAR', locality: 'Changodar Industrial', pincode: '382213', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'SHYAMAL', locality: 'Shyamal', pincode: '380015', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'VASTRAL', locality: 'Vastral', pincode: '382418', city: 'Ahmedabad', zone: 'Ahmedabad Metro' },
  { match: 'MEHSANA', locality: 'Mehsana Industrial', pincode: '384002', city: 'Mehsana', zone: 'Rest of Gujarat' },
  { match: 'ANAND', locality: 'Anand GIDC', pincode: '388001', city: 'Anand', zone: 'Rest of Gujarat' },
  { match: 'JAIPUR', locality: 'Jaipur Site', pincode: '302001', city: 'Jaipur', zone: 'West' },
  { match: 'PUNE', locality: 'Pune Site', pincode: '411001', city: 'Pune', zone: 'West' },
  { match: 'MUNDRA', locality: 'Mundra Port', pincode: '370421', city: 'Mundra', zone: 'Rest of Gujarat' },
  { match: 'VARANASI', locality: 'Varanasi Site', pincode: '221001', city: 'Varanasi', zone: 'North' },
  { match: 'INDORE', locality: 'Indore Site', pincode: '452001', city: 'Indore', zone: 'Central' },
];

export function parseDeliveryLocation(
  deliveryAddress?: string | null,
  shippingAddress?: any,
  billingAddress?: any,
): DeliveryLocationInfo {
  const fullText = [
    deliveryAddress || '',
    shippingAddress?.line1 || '',
    shippingAddress?.city || '',
    shippingAddress?.state || '',
    billingAddress?.line1 || '',
    billingAddress?.city || '',
    billingAddress?.state || '',
  ]
    .join(' ')
    .trim();

  const upper = fullText.toUpperCase();
  const pinMatch = fullText.match(/\b([1-9][0-9]{5})\b/);
  const extractedPin = pinMatch ? pinMatch[1] : '';

  for (const loc of KNOWN_LOCALITIES) {
    if (upper.includes(loc.match) || (extractedPin && extractedPin === loc.pincode)) {
      return {
        locality: loc.locality,
        pincode: extractedPin || loc.pincode,
        city: loc.city,
        zone: loc.zone,
        formattedLocation: `${loc.locality} (PIN ${extractedPin || loc.pincode}) · ${loc.city}`,
      };
    }
  }

  // Fallback parsing by city / state
  let city = 'Ahmedabad';
  let zone = 'Ahmedabad Metro';
  if (upper.includes('SURAT')) { city = 'Surat'; zone = 'Rest of Gujarat'; }
  else if (upper.includes('RAJKOT')) { city = 'Rajkot'; zone = 'Rest of Gujarat'; }
  else if (upper.includes('JAMNAGAR')) { city = 'Jamnagar'; zone = 'Rest of Gujarat'; }
  else if (upper.includes('MORBI')) { city = 'Morbi'; zone = 'Rest of Gujarat'; }
  else if (upper.includes('GANDHINAGAR')) { city = 'Gandhinagar'; zone = 'Rest of Gujarat'; }
  else if (upper.includes('DWARKA')) { city = 'Devbhumi Dwarka'; zone = 'Rest of Gujarat'; }
  else if (upper.includes('BHAVNAGAR')) { city = 'Bhavnagar'; zone = 'Rest of Gujarat'; }
  else if (upper.includes('VADODARA') || upper.includes('BARODA')) { city = 'Vadodara'; zone = 'Rest of Gujarat'; }
  else if (upper.includes('MEHSANA')) { city = 'Mehsana'; zone = 'Rest of Gujarat'; }
  else if (upper.includes('ANAND')) { city = 'Anand'; zone = 'Rest of Gujarat'; }
  else if (upper.includes('CHENNAI') || upper.includes('TAMIL NADU')) { city = 'Chennai'; zone = 'South India'; }
  else if (upper.includes('BENGALURU') || upper.includes('BANGALORE') || upper.includes('KARNATAKA')) { city = 'Bengaluru'; zone = 'South India'; }
  else if (upper.includes('HYDERABAD') || upper.includes('TELANGANA')) { city = 'Hyderabad'; zone = 'South India'; }
  else if (upper.includes('MUMBAI') || upper.includes('MAHARASHTRA')) { city = 'Mumbai'; zone = 'West'; }
  else if (upper.includes('PUNE')) { city = 'Pune'; zone = 'West'; }
  else if (upper.includes('JAIPUR') || upper.includes('RAJASTHAN')) { city = 'Jaipur'; zone = 'West'; }
  else if (upper.includes('DELHI') || upper.includes('NOIDA') || upper.includes('GURGAON')) { city = 'Delhi NCR'; zone = 'North'; }
  else if (upper.includes('VARANASI') || upper.includes('LUCKNOW') || upper.includes('UTTAR PRADESH')) { city = 'Uttar Pradesh'; zone = 'North'; }
  else if (upper.includes('INDORE') || upper.includes('BHOPAL') || upper.includes('MADHYA PRADESH')) { city = 'Madhya Pradesh'; zone = 'Central'; }
  else if (upper.includes('KOLKATA') || upper.includes('WEST BENGAL')) { city = 'Kolkata'; zone = 'East / North-East'; }

  const locality = city;
  return {
    locality,
    pincode: extractedPin || '380001',
    city,
    zone,
    formattedLocation: `${locality} (PIN ${extractedPin || '380001'}) · ${city}`,
  };
}

// ── Backward-compatible helper for legacy callers ──
function determineArea(deliveryAddress?: string, shippingAddress?: any, billingAddress?: any): string {
  const loc = parseDeliveryLocation(deliveryAddress, shippingAddress, billingAddress);
  if (loc.city === 'Ahmedabad') return 'Ahmedabad';
  if (loc.zone === 'Rest of Gujarat') return 'Gujarat';
  if (loc.zone === 'West') return 'West';
  if (loc.zone === 'North') return 'North';
  if (loc.zone === 'Central') return 'Central';
  if (loc.zone === 'South India') return 'South';
  if (loc.zone === 'East / North-East') return 'East / North-East';
  return 'Other';
}

export interface PlannedComponentsCalculation {
  plannedSets: number;
  expectedCovers: number | null;
  expectedFrames: number | null;
  expectedComponentPieces: number | null;
  coversPerSet: number | null;
  framesPerSet: number | null;
  compositionLabel: string;
  configured: boolean;
}

/**
 * Authoritative Planned Component Calculation Function (Rules 23 & 24).
 *
 * Rules:
 * 1. Product Master (coversPerSet, framesPerSet) is the SOLE authority for planned composition.
 * 2. Zero heuristics from product name, SKU, or category text (no DHMC -> 2C assumption).
 * 3. If coversPerSet or framesPerSet is missing/null, expected components are NULL (unknown, never zero).
 */
export function calculatePlannedComponents(
  product: any,
  plannedSets: number
): PlannedComponentsCalculation {
  const sets = Number(plannedSets) || 0;
  const rawC = product?.coversPerSet;
  const rawF = product?.framesPerSet;

  const hasConfig =
    rawC !== null &&
    rawC !== undefined &&
    rawF !== null &&
    rawF !== undefined &&
    !isNaN(Number(rawC)) &&
    !isNaN(Number(rawF));

  if (!hasConfig) {
    return {
      plannedSets: sets,
      expectedCovers: null,
      expectedFrames: null,
      expectedComponentPieces: null,
      coversPerSet: null,
      framesPerSet: null,
      compositionLabel: 'COMPOSITION NOT CONFIGURED',
      configured: false,
    };
  }

  const coversPerSet = Number(rawC);
  const framesPerSet = Number(rawF);
  const expectedCovers = sets * coversPerSet;
  const expectedFrames = sets * framesPerSet;

  let compositionLabel = `${coversPerSet}C + ${framesPerSet}F`;
  if (coversPerSet > 0 && framesPerSet === 0) compositionLabel = 'Cover Only';
  if (coversPerSet === 0 && framesPerSet > 0) compositionLabel = 'Frame Only';

  return {
    plannedSets: sets,
    expectedCovers,
    expectedFrames,
    expectedComponentPieces: expectedCovers + expectedFrames,
    coversPerSet,
    framesPerSet,
    compositionLabel,
    configured: true,
  };
}

export interface ProductionWeightCalculation {
  quantity: number;
  covers: number;
  frames: number;
  pieces: number;
  coversPerSet: number;
  framesPerSet: number;
  coverUnitWeight: number;
  frameUnitWeight: number;
  unitWeight: number;
  weight: number;
  hasConfiguredWeight: boolean;
}

/**
 * Authoritative Centralized Weight Calculation Function.
 * Strictly responsible for weight accounting. Never estimates weights from size/capacity heuristics.
 */
export function calculateProductionWeight(
  product: any,
  quantity: number,
  coversCount?: number | null,
  framesCount?: number | null,
): ProductionWeightCalculation {
  const qty = Number(quantity) || 0;
  const coverUnitWeight = Number(product?.coverUnitWeight || 0);
  const frameUnitWeight = Number(product?.frameUnitWeight || 0);
  const unitWeight = Number(product?.weight || 0);

  const covers =
    coversCount !== undefined && coversCount !== null
      ? Number(coversCount)
      : qty * Number(product?.coversPerSet || 1);
  const frames =
    framesCount !== undefined && framesCount !== null
      ? Number(framesCount)
      : qty * Number(product?.framesPerSet || 1);
  const pieces = covers + frames;

  let totalWeight = 0;
  let hasConfiguredWeight = false;

  if (coverUnitWeight > 0 || frameUnitWeight > 0) {
    totalWeight = (covers * coverUnitWeight) + (frames * frameUnitWeight);
    hasConfiguredWeight = true;
  } else if (unitWeight > 0) {
    totalWeight = qty * unitWeight;
    hasConfiguredWeight = true;
  }

  return {
    quantity: qty,
    covers,
    frames,
    pieces,
    coversPerSet:
      product?.coversPerSet !== null && product?.coversPerSet !== undefined
        ? Number(product.coversPerSet)
        : 1,
    framesPerSet:
      product?.framesPerSet !== null && product?.framesPerSet !== undefined
        ? Number(product.framesPerSet)
        : 1,
    coverUnitWeight,
    frameUnitWeight,
    unitWeight,
    weight: Math.round(totalWeight * 100) / 100,
    hasConfiguredWeight,
  };
}

export function isPlantHeadTradingProduct(product: any, item?: any): boolean {
  if (baseIsTradingProduct(product, item)) return true;
  const name = String(product?.name || item?.productNameSnapshot || item?.customProductName || item?.productName || '').toUpperCase();
  const sku = String(product?.sku || item?.productCodeSnapshot || item?.productCode || '').toUpperCase();
  const cat = String(product?.category || '').toUpperCase();
  if (
    name.includes('MOULDED') ||
    name.includes('COVERBLOCK') ||
    name.includes('COVER BLOCK') ||
    cat.includes('MOULDED') ||
    cat.includes('COVERBLOCK') ||
    /\b(WCB|PCB|HTCB|FRCCP)\b/.test(`${name} ${sku}`)
  ) {
    return true;
  }
  return false;
}

export function isPlantHeadManufacturingOrder(order: any): boolean {
  return hasManufacturingItems(order) && !isPureTradingOrder(order);
}
