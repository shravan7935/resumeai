/**
 * Unmarshals a Firestore REST API typed value object into a plain JS value.
 */
export function unmarshalFirestoreValue(valueObj: any): any {
  if (!valueObj || typeof valueObj !== 'object') return null;
  if ('stringValue' in valueObj) return valueObj.stringValue;
  if ('integerValue' in valueObj) return parseInt(valueObj.integerValue, 10);
  if ('doubleValue' in valueObj) return parseFloat(valueObj.doubleValue);
  if ('booleanValue' in valueObj) return Boolean(valueObj.booleanValue);
  if ('timestampValue' in valueObj) return valueObj.timestampValue;
  if ('nullValue' in valueObj) return null;
  if ('arrayValue' in valueObj) {
    const values = valueObj.arrayValue?.values || [];
    return values.map(unmarshalFirestoreValue);
  }
  if ('mapValue' in valueObj) {
    const fields = valueObj.mapValue?.fields || {};
    const res: Record<string, any> = {};
    for (const key of Object.keys(fields)) {
      res[key] = unmarshalFirestoreValue(fields[key]);
    }
    return res;
  }
  return null;
}

/**
 * Unmarshals a full Firestore document payload.
 */
export function unmarshalFirestoreDoc(docData: any): Record<string, any> {
  if (!docData?.fields) return {};
  const result: Record<string, any> = {};
  for (const key of Object.keys(docData.fields)) {
    result[key] = unmarshalFirestoreValue(docData.fields[key]);
  }
  return result;
}

/**
 * Marshals a plain JS value into a Firestore REST API typed value object.
 */
export function marshalFirestoreValue(value: any): Record<string, any> {
  if (value === null || value === undefined) {
    return { nullValue: null };
  }
  if (typeof value === 'string') {
    return { stringValue: value };
  }
  if (typeof value === 'boolean') {
    return { booleanValue: value };
  }
  if (typeof value === 'number') {
    if (Number.isInteger(value)) {
      return { integerValue: String(value) };
    }
    return { doubleValue: value };
  }
  if (Array.isArray(value)) {
    return {
      arrayValue: {
        values: value
          .filter((item) => item !== undefined)
          .map((item) => marshalFirestoreValue(item)),
      },
    };
  }
  if (typeof value === 'object') {
    const fields: Record<string, any> = {};
    for (const [k, v] of Object.entries(value)) {
      if (v !== undefined) {
        fields[k] = marshalFirestoreValue(v);
      }
    }
    return { mapValue: { fields } };
  }
  return { stringValue: String(value) };
}

/**
 * Marshals a plain JS object into a Firestore REST API fields map.
 */
export function marshalFirestoreFields(obj: Record<string, any>): Record<string, any> {
  const fields: Record<string, any> = {};
  for (const [k, v] of Object.entries(obj)) {
    if (v !== undefined) {
      fields[k] = marshalFirestoreValue(v);
    }
  }
  return fields;
}
