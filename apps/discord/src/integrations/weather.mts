import {
  ContainerBuilder,
  type Interaction,
  MessageFlags,
  SeparatorBuilder,
  TextDisplayBuilder,
} from 'discord.js'
import type { IconName } from '../emojis/catalog.mjs'
import { icon } from '../emojis/icon.mjs'
import { fetchJson } from '../utils/http.mjs'
import { field, footnote } from '../utils/layout.mjs'
import { languageOf } from '../utils/markdown.mjs'
import { text } from '../utils/replies.mjs'

export type WeatherUnits = 'metric' | 'imperial'

interface Place {
  name: string
  admin1?: string
  country?: string
  latitude: number
  longitude: number
}

interface Forecast {
  current: {
    temperature_2m: number
    apparent_temperature: number
    relative_humidity_2m: number
    weather_code: number
    wind_speed_10m: number
    is_day: number
  }
  current_units: { temperature_2m: string; wind_speed_10m: string }
  daily: {
    time: string[]
    temperature_2m_max: number[]
    temperature_2m_min: number[]
    weather_code: number[]
  }
}

/** WMO weather interpretation codes, as Open-Meteo reports them. */
const CONDITIONS: Record<number, { icon: IconName; key: string }> = {
  0: { icon: 'clear', key: 'commands/weather:clear' },
  1: { icon: 'mainlyClear', key: 'commands/weather:mainlyClear' },
  2: { icon: 'partlyCloudy', key: 'commands/weather:partlyCloudy' },
  3: { icon: 'overcast', key: 'commands/weather:overcast' },
  45: { icon: 'fog', key: 'commands/weather:fog' },
  48: { icon: 'fog', key: 'commands/weather:fog' },
  51: { icon: 'rain', key: 'commands/weather:drizzle' },
  53: { icon: 'rain', key: 'commands/weather:drizzle' },
  55: { icon: 'rain', key: 'commands/weather:drizzle' },
  56: { icon: 'rain', key: 'commands/weather:freezingDrizzle' },
  57: { icon: 'rain', key: 'commands/weather:freezingDrizzle' },
  61: { icon: 'rain', key: 'commands/weather:rain' },
  63: { icon: 'rain', key: 'commands/weather:rain' },
  65: { icon: 'rain', key: 'commands/weather:heavyRain' },
  66: { icon: 'rain', key: 'commands/weather:freezingRain' },
  67: { icon: 'rain', key: 'commands/weather:freezingRain' },
  71: { icon: 'snow', key: 'commands/weather:snow' },
  73: { icon: 'snow', key: 'commands/weather:snow' },
  75: { icon: 'heavySnow', key: 'commands/weather:heavySnow' },
  77: { icon: 'snow', key: 'commands/weather:snow' },
  80: { icon: 'rain', key: 'commands/weather:showers' },
  81: { icon: 'rain', key: 'commands/weather:showers' },
  82: { icon: 'thunderstorm', key: 'commands/weather:heavyShowers' },
  85: { icon: 'snow', key: 'commands/weather:snowShowers' },
  86: { icon: 'snow', key: 'commands/weather:snowShowers' },
  95: { icon: 'thunderstorm', key: 'commands/weather:thunderstorm' },
  96: { icon: 'thunderstorm', key: 'commands/weather:thunderstorm' },
  99: { icon: 'thunderstorm', key: 'commands/weather:thunderstorm' },
}
const UNKNOWN_CONDITION = {
  icon: 'temperature',
  key: 'commands/weather:unknown',
} as const

export async function findPlace(
  query: string,
  locale: string,
): Promise<Place | undefined> {
  const url = new URL('https://geocoding-api.open-meteo.com/v1/search')
  url.searchParams.set('name', query)
  url.searchParams.set('count', '1')
  url.searchParams.set('language', languageOf(locale))
  url.searchParams.set('format', 'json')
  const { results } = await fetchJson<{ results?: Place[] }>(url.href)
  return results?.[0]
}

export async function fetchForecast(
  place: Place,
  units: WeatherUnits,
): Promise<Forecast> {
  const url = new URL('https://api.open-meteo.com/v1/forecast')
  url.searchParams.set('latitude', String(place.latitude))
  url.searchParams.set('longitude', String(place.longitude))
  url.searchParams.set(
    'current',
    'temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,is_day',
  )
  url.searchParams.set(
    'daily',
    'temperature_2m_max,temperature_2m_min,weather_code',
  )
  url.searchParams.set('forecast_days', '3')
  url.searchParams.set('timezone', 'auto')
  if (units === 'imperial') {
    url.searchParams.set('temperature_unit', 'fahrenheit')
    url.searchParams.set('wind_speed_unit', 'mph')
  }
  return fetchJson<Forecast>(url.href)
}

export async function buildWeatherMessage(
  interaction: Interaction,
  place: Place,
  forecast: Forecast,
) {
  const { current, daily } = forecast
  const degrees = forecast.current_units.temperature_2m
  // Open-Meteo labels miles per hour "mp/h".
  const speed = forecast.current_units.wind_speed_10m.replace('mp/h', 'mph')
  const now = CONDITIONS[current.weather_code] ?? UNKNOWN_CONDITION
  const where = [place.name, place.admin1, place.country]
    .filter((part, index, parts) => part && parts.indexOf(part) === index)
    .join(', ')
  // The dates are the place's own calendar days, so format them as UTC.
  const weekday = new Intl.DateTimeFormat(interaction.locale, {
    weekday: 'long',
    timeZone: 'UTC',
  })

  const days = await Promise.all(
    daily.time.map(async (date, index) => {
      const condition =
        CONDITIONS[daily.weather_code[index]] ?? UNKNOWN_CONDITION
      return field(
        weekday.format(new Date(`${date}T00:00:00Z`)),
        await text(interaction, 'commands/weather:range', {
          low: `${Math.round(daily.temperature_2m_min[index])}${degrees}`,
          high: `${Math.round(daily.temperature_2m_max[index])}${degrees}`,
        }),
        condition.icon,
      )
    }),
  )

  const container = new ContainerBuilder()
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(
        [
          `## ${where}`,
          `${icon(now.icon)} ${await text(
            interaction,
            'commands/weather:current',
            {
              temperature: `${Math.round(current.temperature_2m)}${degrees}`,
              feelsLike: `${Math.round(current.apparent_temperature)}${degrees}`,
              condition: await text(interaction, now.key),
            },
          )}`,
          await text(interaction, 'commands/weather:details', {
            humidity: current.relative_humidity_2m,
            wind: `${Math.round(current.wind_speed_10m)} ${speed}`,
          }),
        ].join('\n'),
      ),
    )
    // Now and the days ahead are two kinds of information.
    .addSeparatorComponents(new SeparatorBuilder())
    .addTextDisplayComponents(
      new TextDisplayBuilder().setContent(days.join('\n')),
      new TextDisplayBuilder().setContent(
        footnote(
          await text(interaction, 'commands/fun:poweredBy', {
            service: 'Open-Meteo.com',
          }),
        ),
      ),
    )
  return {
    components: [container],
    flags: MessageFlags.IsComponentsV2 as const,
    allowedMentions: { parse: [] },
  }
}
