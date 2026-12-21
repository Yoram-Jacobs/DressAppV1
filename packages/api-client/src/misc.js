import { client } from './_singleton.js';

export const calendar = {
  calendarStatus: () => client.get('/calendar/status').then((r) => r.data),
  calendarUpcoming: (hours = 48) =>
    client.get('/calendar/upcoming', { params: { hours_ahead: hours } }).then((r) => r.data),
};

export const misc = {
  predictMeasurements: (body) => client.post('/sizes/predict-measurements', body).then((r) => r.data),
  analyzeUrl: (body) => client.post('/sizes/analyze-url', body).then((r) => r.data),
  analyzeChart: (body) => client.post('/sizes/analyze-chart', body).then((r) => r.data),
  requestStore: (body) => client.post('/sizes/request-store', body).then((r) => r.data),
  getWeather: (params = {}) => client.get('/weather', { params }).then((r) => r.data),
  getSocialLinks: () => client.get('/social-links').then((r) => r.data),
};

