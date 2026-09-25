import { z } from 'zod';
import { isLocalDate } from './dates';
import { isSupportedCurrency } from './money';

export const amountField = z.union([z.string(), z.number()]);
export const localDateField = z.string().refine(isLocalDate, 'Fecha inválida');
export const currencyField = z.string().refine(isSupportedCurrency, 'Moneda no soportada');
export const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .optional()
    .nullable()
    .transform((v) => (v ? v : null));
