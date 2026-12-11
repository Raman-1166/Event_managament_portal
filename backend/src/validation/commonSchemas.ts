import { z } from 'zod';

export function positiveIntField(fieldName: string) {
  return z
    .number({
      required_error: `${fieldName} is required`,
      invalid_type_error: `${fieldName} must be an integer`,
    })
    .int(`${fieldName} must be an integer`)
    .min(1, `${fieldName} must be at least 1`);
}
