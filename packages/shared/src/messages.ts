/** A number in a message, with what it measures, so a screen can show it in its own units. */
export interface MessageValue { value: number; quantity: 'flow' | 'head' | 'power' | 'length' | 'temp' | 'pressure' }

const METRIC: Record<MessageValue['quantity'], [string, number]> = {
  flow: ['m³/h', 1], head: ['m', 1], power: ['kW', 1], length: ['mm', 0], temp: ['°C', 0], pressure: ['bar', 1],
};

/** Put the values into a message template; `format` decides the units. */
export function fillMessage(template: string, values: Record<string, MessageValue> | undefined, format?: (v: MessageValue) => string): string {
  const metric = (v: MessageValue) => `${v.value.toFixed(METRIC[v.quantity][1])} ${METRIC[v.quantity][0]}`;
  return template.replace(/\{(\w+)\}/g, (whole, name: string) => {
    const v = values?.[name];
    return v ? (format ?? metric)(v) : whole;
  });
}
