/**
 * C3IS: Community Climate Change Impact Service, version 2.0
 *
 * Google Earth Engine app. Pick a district anywhere in the world and see its
 * climate hazards (heat, heavy rain, drought, floods) and how many people live
 * in the affected places.
 *
 * Created by Nail Beisekenov, https://nailbeisekenov.github.io
 * Paper about the first version: Levin et al. (2023), Remote Sensing 15(21), 5160,
 * https://doi.org/10.3390/rs15215160
 */

// ---------------------------------------------------------------- settings

// The address of the app keeps the place, layer and year, so a view can be shared as a link.
var START = {
  country: ui.url.get('country', 'USA'),
  region: ui.url.get('region', 'Tennessee'),
  district: ui.url.get('district', 'Davidson'),
  layer: ui.url.get('layer', 0),
  year: ui.url.get('year', 2025)
};
var LAST_YEAR = 2025; // last year with a complete summer in all yearly layers
var HEAT_ISLAND = 3; // °C above rural land that counts as a heat island
var HOT_DAY = 35; // °C, daily maximum air temperature

var HEAT = ['#313695', '#74add1', '#e0f3f8', '#fee090', '#f46d43', '#a50026'];
var RAIN = ['#f7fbff', '#c6dbef', '#6baed6', '#2171b5', '#08306b'];
var DRY = ['#8c510a', '#d8b365', '#f5f5f5', '#5ab4ac', '#01665e'];
var CROWD = ['#fff7ec', '#fdd49e', '#fc8d59', '#d7301f', '#7f0000'];
var ACCENT = '#0a665d';

// -------------------------------------------------------------------- data

// Boundaries: FAO Global Administrative Unit Layers, 2024
var districts = ee.FeatureCollection('projects/sat-io/open-datasets/FAO/GAUL/GAUL_2024_L2');
var countries = ee.FeatureCollection('projects/sat-io/open-datasets/FAO/GAUL/GAUL_2024_L0');

var people = ee.Image('JRC/GHSL/P2023A/GHS_POP/2020').select('population_count');
var built = ee.Image('JRC/GHSL/P2023A/GHS_BUILT_S/2020').select('built_surface').divide(10000);
var landCover = ee.ImageCollection('ESA/WorldCover/v200').first().select('Map');
var flood = ee.ImageCollection('JRC/CEMS_GLOFAS/FloodHazard/v2_1').select('RP100_depth').mosaic();

/** June to August in the north, December to February in the south. */
function summer(year, south) {
  var start = south ? ee.Date.fromYMD(ee.Number(year).subtract(1), 12, 1) : ee.Date.fromYMD(year, 6, 1);
  return ee.DateRange(start, start.advance(3, 'month'));
}

/** Mean summer land surface temperature from MODIS Aqua, °C, 1 km. */
function modisHeat(year, south, time) {
  return ee.ImageCollection('MODIS/061/MYD11A2')
    .filterDate(summer(year, south))
    .map(function (image) {
      var good = image.select('QC_' + time).bitwiseAnd(3).lte(1);
      return image.select('LST_' + time + '_1km').updateMask(good).resample('bilinear');
    })
    .mean()
    .multiply(0.02)
    .subtract(273.15)
    .rename('value');
}

/** Median summer land surface temperature from Landsat 8 and 9 over three summers, °C, 30 m. */
function landsatHeat(year, south, area) {
  var ranges = [year - 2, year - 1, year].map(function (y) {
    var range = summer(y, south);
    return ee.Filter.date(range.start(), range.end());
  });
  return ee.ImageCollection('LANDSAT/LC08/C02/T1_L2')
    .merge(ee.ImageCollection('LANDSAT/LC09/C02/T1_L2'))
    .filterBounds(area)
    .filter(ee.Filter.or.apply(null, ranges))
    .map(function (image) {
      // bits 1 to 4: dilated cloud, cirrus, cloud, cloud shadow
      var clear = image.select('QA_PIXEL').bitwiseAnd(30).eq(0);
      return image.select('ST_B10').updateMask(clear);
    })
    .median()
    .multiply(0.00341802)
    .add(149 - 273.15)
    .rename('value');
}

/** Summer day temperature minus the mean of rural land in the same district, °C. */
function heatIsland(year, south, area) {
  var heat = modisHeat(year, south, 'Day');
  var rural = built.lt(0.05).and(landCover.neq(80));
  var reference = heat.updateMask(rural).reduceRegion({
    reducer: ee.Reducer.mean(),
    geometry: area,
    scale: 1000,
    maxPixels: 1e10,
    bestEffort: true
  });
  return heat.subtract(ee.Number(reference.get('value')));
}

function dailyWeather(year) {
  return ee.ImageCollection('ECMWF/ERA5_LAND/DAILY_AGGR').filterDate(year + '-01-01', year + 1 + '-01-01');
}

// Every layer: title, unit, years it covers, map scale in meters, colors, source and image.
var LAYERS = [
  {
    title: 'Summer heat, street scale',
    unit: '°C',
    years: [2015, LAST_YEAR],
    scale: 30,
    palette: HEAT,
    about: 'Temperature of the ground on clear summer days, median of three summers. Pixels of 30 m show streets and parks.',
    source: 'Landsat 8 and 9',
    image: landsatHeat
  },
  {
    title: 'Summer heat, day',
    unit: '°C',
    years: [2003, LAST_YEAR],
    scale: 1000,
    palette: HEAT,
    about: 'Mean temperature of the ground in the early afternoon in summer.',
    source: 'MODIS Aqua, 1 km',
    image: function (year, south) {
      return modisHeat(year, south, 'Day');
    }
  },
  {
    title: 'Summer heat, night',
    unit: '°C',
    years: [2003, LAST_YEAR],
    scale: 1000,
    palette: HEAT,
    about: 'Mean temperature of the ground at night in summer. Hot nights give people no time to cool down.',
    source: 'MODIS Aqua, 1 km',
    image: function (year, south) {
      return modisHeat(year, south, 'Night');
    }
  },
  {
    title: 'Urban heat island',
    unit: '°C',
    years: [2003, LAST_YEAR],
    scale: 1000,
    palette: HEAT,
    about: 'How much hotter a place is on summer days than the rural land of the same district.',
    source: 'MODIS Aqua, GHSL and WorldCover, 1 km',
    image: heatIsland
  },
  {
    title: 'Hot days',
    unit: 'days a year',
    years: [1951, LAST_YEAR],
    scale: 11132,
    palette: HEAT,
    about: 'Days in the year when the air was hotter than ' + HOT_DAY + ' °C.',
    source: 'ERA5-Land, about 11 km',
    image: function (year) {
      return dailyWeather(year)
        .select('temperature_2m_max')
        .map(function (image) {
          return image.gt(HOT_DAY + 273.15);
        })
        .sum()
        .rename('value');
    }
  },
  {
    title: 'Heaviest rain in one day',
    unit: 'mm',
    years: [1951, LAST_YEAR],
    scale: 11132,
    palette: RAIN,
    about: 'Rain on the wettest day of the year.',
    source: 'ERA5-Land, about 11 km',
    image: function (year) {
      return dailyWeather(year).select('total_precipitation_sum').max().multiply(1000).rename('value');
    }
  },
  {
    title: 'Drought',
    unit: 'PDSI',
    years: [1958, 2024],
    scale: 4638,
    palette: DRY,
    range: [-4, 4],
    about: 'Palmer Drought Severity Index, mean of the year. Below -2 is a drought, below -4 an extreme one.',
    source: 'TerraClimate, about 4 km',
    image: function (year) {
      return ee.ImageCollection('IDAHO_EPSCOR/TERRACLIMATE')
        .filterDate(year + '-01-01', year + 1 + '-01-01')
        .select('pdsi')
        .mean()
        .multiply(0.01)
        .rename('value');
    }
  },
  {
    title: 'River flood, once in 100 years',
    unit: 'm of water',
    scale: 90,
    palette: RAIN.slice(1),
    range: [0, 6],
    about: 'Depth of a flood that has a 1% chance every year. Small streams and sea floods are not included.',
    source: 'Copernicus GloFAS, 90 m',
    image: function () {
      return flood.updateMask(flood.gt(0)).rename('value');
    }
  },
  {
    title: 'People',
    unit: 'per hectare',
    scale: 100,
    palette: CROWD,
    range: [0, 50],
    about: 'Where people lived in 2020.',
    source: 'GHSL, 100 m',
    image: function () {
      return people.updateMask(people.gt(0.1)).rename('value');
    }
  },
  {
    title: 'Land cover',
    scale: 10,
    about: 'What covered the ground in 2021.',
    source: 'ESA WorldCover, 10 m',
    classes: [
      [10, '#006400', 'Trees'],
      [20, '#ffbb22', 'Shrubs'],
      [30, '#ffff4c', 'Grass'],
      [40, '#f096ff', 'Crops'],
      [50, '#fa0000', 'Built-up'],
      [60, '#b4b4b4', 'Bare ground'],
      [70, '#f0f0f0', 'Snow and ice'],
      [80, '#0064c8', 'Water'],
      [90, '#0096a0', 'Wetland'],
      [95, '#00cf75', 'Mangroves'],
      [100, '#fae6a0', 'Moss and lichen']
    ],
    image: function () {
      return landCover.rename('value');
    }
  }
];

// --------------------------------------------------------------- interface

function makeMap() {
  var map = ui.Map();
  map.setOptions('Light', {
    Light: [
      {elementType: 'geometry', stylers: [{saturation: -100}, {lightness: 25}]},
      {elementType: 'labels.icon', stylers: [{visibility: 'off'}]},
      {elementType: 'labels.text.fill', stylers: [{color: '#5a6663'}]},
      {featureType: 'poi', stylers: [{visibility: 'off'}]},
      {featureType: 'transit', stylers: [{visibility: 'off'}]},
      {featureType: 'water', elementType: 'geometry', stylers: [{color: '#cfdadd'}]}
    ]
  });
  map.setControlVisibility({all: false, zoomControl: true, scaleControl: true, mapTypeControl: true});
  map.style().set({cursor: 'crosshair'});
  return map;
}
function badge(position) {
  return ui.Label('', {position: position, fontSize: '16px', fontWeight: 'bold', padding: '4px 10px', shown: false});
}

var map = makeMap(); // the chosen year
var before = makeMap(); // the earlier year, shown on the left when two years are compared
var mapYear = badge('bottom-right');
var beforeYear = badge('bottom-left');
map.add(mapYear);
before.add(beforeYear);
ui.Map.Linker([map, before]);

function text(value, style) {
  var base = {fontSize: '13px', color: '#1b2422', margin: '4px 12px'};
  Object.keys(style || {}).forEach(function (key) {
    base[key] = style[key];
  });
  return ui.Label(value, base);
}
function heading(value) {
  return text(value, {fontSize: '15px', fontWeight: 'bold', margin: '16px 12px 4px'});
}
function note(value) {
  return text(value, {color: '#5a6663', fontSize: '12px'});
}
function link(value, url) {
  var label = text(value, {color: ACCENT, fontSize: '12px', margin: '4px 0 4px 12px'});
  label.setUrl(url);
  return label;
}

var wide = {stretch: 'horizontal', margin: '4px 12px'};
var countrySelect = ui.Select({placeholder: 'Loading countries', style: wide});
var regionSelect = ui.Select({placeholder: 'Region', style: wide});
var districtSelect = ui.Select({placeholder: 'District', style: wide});
var layerSelect = ui.Select({
  items: LAYERS.map(function (layer, i) {
    return {label: layer.title, value: String(i)};
  }),
  value: '0',
  style: wide
});
var yearSlider = ui.Slider({min: 2015, max: LAST_YEAR, value: LAST_YEAR, step: 1, style: wide});
var yearRow = ui.Panel([text('Year', {margin: '8px 0 4px 12px'}), yearSlider], ui.Panel.Layout.flow('horizontal'));
var compare = ui.Checkbox({label: 'Compare with an earlier year', style: {margin: '4px 12px', fontSize: '13px'}});
var beforeSlider = ui.Slider({min: 2015, max: LAST_YEAR, value: 2015, step: 1, style: wide});
var beforeRow = ui.Panel(
  [text('Before', {margin: '8px 0 4px 12px'}), beforeSlider],
  ui.Panel.Layout.flow('horizontal'),
  {shown: false}
);
var pointValue = note('');
var legend = ui.Panel();
var facts = ui.Panel();
var chart = ui.Panel();
var download = ui.Panel();

var side = ui.Panel({
  widgets: [
    text('C3IS', {fontSize: '24px', fontWeight: 'bold', color: ACCENT, margin: '14px 12px 0'}),
    text('Climate hazards of a place and the people who live with them'),
    heading('1. Choose a place'),
    note('Use the lists or click the map. A click inside the place shows the value at that point.'),
    countrySelect,
    regionSelect,
    districtSelect,
    heading('2. Choose a layer'),
    layerSelect,
    yearRow,
    compare,
    beforeRow,
    legend,
    pointValue,
    download,
    heading('3. Who is affected'),
    facts,
    chart,
    heading('About'),
    note('The data come from satellites and climate models. They help to compare places and do not replace local measurements.'),
    ui.Panel(
      [
        link('Paper', 'https://doi.org/10.3390/rs15215160'),
        link('Code and guide', 'https://github.com/beisekenovnail/C3IS')
      ],
      ui.Panel.Layout.flow('horizontal')
    ),
    ui.Panel([link('Created by Nail Beisekenov', 'https://nailbeisekenov.github.io')], null, {margin: '0 0 16px'})
  ],
  style: {width: '340px'}
});

// ------------------------------------------------------------------- state

var place = null; // {id, feature, geometry, name, south, area}
var jobs = {}; // latest request of every kind, so that late answers are dropped

/** Runs an Earth Engine request and keeps only the answer to the latest one. */
function ask(kind, object, done, failed) {
  var id = (jobs[kind] || 0) + 1;
  jobs[kind] = id;
  object.evaluate(function (result, error) {
    if (jobs[kind] !== id) return;
    if (error) {
      if (failed) failed(error);
    } else {
      done(result);
    }
  });
}

function thousands(value) {
  return String(Math.round(value)).replace(/\B(?=(\d{3})+$)/g, ',');
}
/** Two significant figures are enough for modeled population. */
function roughly(value) {
  if (value < 100) return value < 1 ? '0' : 'fewer than 100';
  var step = Math.pow(10, Math.floor(Math.log(value) / Math.LN10) - 1);
  return thousands(Math.round(value / step) * step);
}
function percent(part, whole) {
  if (!whole) return '';
  var share = (100 * part) / whole;
  return share > 0 && share < 1 ? 'less than 1%' : Math.round(share) + '%';
}

// ------------------------------------------------------------------ places

function fill(select, list, value) {
  select.setValue(null, false); // without this the list does not show a value that stays the same
  select.items().reset(list);
  select.setPlaceholder('Choose');
  select.setValue(list.indexOf(value) < 0 ? null : value, false);
}
function inCountry(iso) {
  return districts.filter(ee.Filter.eq('iso3_code', iso));
}
function inRegion(iso, region) {
  return inCountry(iso).filter(ee.Filter.eq('gaul1_name', region));
}
function names(collection, field) {
  return collection.aggregate_array(field).distinct().sort();
}
function shapeOf(where) {
  return ee.Feature(inRegion(where.country, where.region).filter(ee.Filter.eq('gaul2_name', where.district)).first());
}

function loadRegions(iso, value, next) {
  regionSelect.setPlaceholder('Loading');
  fill(districtSelect, [], null);
  districtSelect.setPlaceholder('District');
  ask('regions', names(inCountry(iso), 'gaul1_name'), function (list) {
    fill(regionSelect, list, value);
    if (next) next();
  });
}
function loadDistricts(iso, region, value) {
  districtSelect.setPlaceholder('Loading');
  ask('districts', names(inRegion(iso, region), 'gaul2_name'), function (list) {
    fill(districtSelect, list, value);
    // A region without smaller units opens at once.
    if (!value && list.length === 1) districtSelect.setValue(list[0]);
  });
}

/** Shows the names of a place in the three lists. Before the countries have loaded it only remembers the place. */
var countryCodes = [];
var namedPlace = START;
function showNames(where) {
  namedPlace = where;
  if (countryCodes.indexOf(where.country) < 0) return;
  countrySelect.setValue(where.country, false);
  loadRegions(where.country, where.region, function () {
    loadDistricts(where.country, where.region, where.district);
  });
}

/** `where` holds the names of the country, region and district for the lists and the link. */
function openPlace(feature, where) {
  var name = where.district === where.region ? where.region : where.district + ', ' + where.region;
  facts.widgets().reset([note('Working...')]);
  ask(
    'place',
    ee.Dictionary({
      id: feature.get('gaul2_code'),
      center: feature.geometry().centroid(1000).coordinates(),
      area: feature.geometry().area(1000)
    }),
    function (info) {
      place = {
        id: info.id,
        feature: feature,
        geometry: feature.geometry(),
        name: name,
        where: where,
        south: info.center[1] < 0,
        area: info.area
      };
      var side = Math.sqrt(info.area) / 1000; // km
      map.setCenter(info.center[0], info.center[1], Math.max(3, Math.min(13, Math.round(15.4 - Math.log(side) / Math.LN2))));
      showLayer();
      showFacts();
      showChart();
    },
    function () {
      facts.widgets().reset([note('This place could not be opened. Please choose another one.')]);
    }
  );
}

countrySelect.onChange(function (iso) {
  loadRegions(iso, null);
});
regionSelect.onChange(function (region) {
  loadDistricts(countrySelect.getValue(), region, null);
});
districtSelect.onChange(function (district) {
  var where = {country: countrySelect.getValue(), region: regionSelect.getValue(), district: district};
  openPlace(shapeOf(where), where);
});

function clicked(coords) {
  var point = ee.Geometry.Point([coords.lon, coords.lat]);
  var feature = ee.Feature(districts.filterBounds(point).first());
  ask('click', feature.toDictionary(), function (hit) {
    if (place && hit.gaul2_code === place.id) {
      showValue(point);
      return;
    }
    var where = {country: hit.iso3_code, region: hit.gaul1_name, district: hit.gaul2_name};
    showNames(where);
    openPlace(feature, where);
  });
}
map.onClick(clicked);
before.onClick(clicked);

function showValue(point) {
  var layer = currentLayer();
  pointValue.setValue('Reading the value...');
  ask(
    'value',
    layer
      .image(yearSlider.getValue(), place.south, place.geometry)
      .reduceRegion({reducer: ee.Reducer.first(), geometry: point, scale: layer.scale}),
    function (result) {
      var value = result.value;
      if (value === null || value === undefined) {
        pointValue.setValue('At this point: no data');
      } else if (layer.classes) {
        layer.classes.forEach(function (item) {
          if (item[0] === value) pointValue.setValue('At this point: ' + item[2].toLowerCase());
        });
      } else {
        pointValue.setValue('At this point: ' + value.toFixed(1) + ' ' + layer.unit);
      }
    },
    function () {
      pointValue.setValue('The value could not be read.');
    }
  );
}

// ------------------------------------------------------------------- layer

function currentLayer() {
  return LAYERS[Number(layerSelect.getValue())];
}

function comparing() {
  return compare.getValue() && !!currentLayer().years;
}

function colorBar(palette, min, max, unit) {
  var digits = max - min < 10 ? 1 : 0;
  var bar = ui.Thumbnail({
    image: ee.Image.pixelLonLat().select(0),
    params: {bbox: [0, 0, 100, 10], dimensions: '300x12', format: 'png', min: 0, max: 100, palette: palette},
    style: {stretch: 'horizontal', margin: '4px 12px 0', maxHeight: '12px'}
  });
  var ends = ui.Panel(
    [
      text(min.toFixed(digits), {margin: '2px 12px', fontSize: '12px'}),
      text(unit, {margin: '2px 0', fontSize: '12px', stretch: 'horizontal', textAlign: 'center'}),
      text(max.toFixed(digits), {margin: '2px 12px', fontSize: '12px'})
    ],
    ui.Panel.Layout.flow('horizontal')
  );
  return [bar, ends];
}

function classList(classes) {
  return classes.map(function (item) {
    return ui.Panel(
      [ui.Label('', {backgroundColor: item[1], padding: '7px', margin: '3px 8px 3px 12px'}), text(item[2], {margin: '3px 0', fontSize: '12px'})],
      ui.Panel.Layout.flow('horizontal')
    );
  });
}

function draw(layer, image, style, key) {
  var outline = ee.FeatureCollection([place.feature]).style({color: '1b2422', fillColor: '00000000', width: 2});
  map.layers().reset([ui.Map.Layer(image, style, layer.title, true, 0.85), ui.Map.Layer(outline, {}, place.name)]);
  if (comparing()) {
    var earlier = layer.image(beforeSlider.getValue(), place.south, place.geometry).clip(place.geometry);
    before.layers().reset([ui.Map.Layer(earlier, style, layer.title, true, 0.85), ui.Map.Layer(outline, {}, place.name)]);
  }
  legend.widgets().reset(key.concat([note(layer.about + ' Source: ' + layer.source + '.')]));
}

function showLayer() {
  if (!place) return;
  var layer = currentLayer();
  var year = yearSlider.getValue();
  var image = layer.image(year, place.south, place.geometry).clip(place.geometry);
  pointValue.setValue('');
  mapYear.setValue(String(year)).style().set('shown', comparing());
  beforeYear.setValue(String(beforeSlider.getValue())).style().set('shown', comparing());
  ui.url.set({
    country: place.where.country,
    region: place.where.region,
    district: place.where.district,
    layer: Number(layerSelect.getValue()),
    year: year
  });
  offerDownload(layer, image, year);

  if (layer.classes) {
    var codes = layer.classes.map(function (item) {
      return item[0];
    });
    var colors = layer.classes.map(function (item) {
      return item[1];
    });
    var order = codes.map(function (code, i) {
      return i;
    });
    jobs.stretch = (jobs.stretch || 0) + 1;
    draw(layer, image.remap(codes, order), {min: 0, max: codes.length - 1, palette: colors}, classList(layer.classes));
    return;
  }
  if (layer.range) {
    jobs.stretch = (jobs.stretch || 0) + 1;
    draw(
      layer,
      image,
      {min: layer.range[0], max: layer.range[1], palette: layer.palette},
      colorBar(layer.palette, layer.range[0], layer.range[1], layer.unit)
    );
    return;
  }

  // The colors follow the values of the place, without the 2% at each end.
  legend.widgets().reset([note('Working...')]);
  ask(
    'stretch',
    image.reduceRegion({
      reducer: ee.Reducer.percentile([2, 98], ['low', 'high']),
      geometry: place.geometry,
      scale: Math.max(layer.scale, Math.sqrt(place.area) / 250),
      maxPixels: 1e9,
      bestEffort: true
    }),
    function (stats) {
      if (stats.value_low === null || stats.value_low === undefined) {
        map.layers().reset([]);
        legend.widgets().reset([note('No data for this place and year.')]);
        return;
      }
      var low = stats.value_low;
      var high = Math.max(stats.value_high, low + 1);
      draw(layer, image, {min: low, max: high, palette: layer.palette}, colorBar(layer.palette, low, high, layer.unit));
    },
    function () {
      legend.widgets().reset([note('This layer could not be calculated here. Please try another year or a smaller place.')]);
    }
  );
}

function offerDownload(layer, image, year) {
  var button = ui.Button({
    label: 'Download this layer (GeoTIFF)',
    style: wide,
    onClick: function () {
      button.setDisabled(true);
      image.toFloat().getDownloadURL(
        {
          name: ('C3IS ' + place.name + ' ' + layer.title + (layer.years ? ' ' + year : '')).replace(/[^A-Za-z0-9]+/g, '_'),
          region: place.geometry.bounds(),
          scale: Math.ceil(Math.max(layer.scale, Math.sqrt(place.area) / 1500)),
          crs: 'EPSG:4326',
          format: 'ZIPPED_GEO_TIFF'
        },
        function (url, error) {
          button.setDisabled(false);
          download.widgets().reset(url ? [button, link('The file is ready, click to save', url)] : [button, note('The file could not be made: ' + error)]);
        }
      );
    }
  });
  download.widgets().reset([button]);
}

/** Fits both year sliders to the years of the layer. */
function fitYears(layer) {
  yearRow.style().set('shown', !!layer.years);
  compare.style().set('shown', !!layer.years);
  beforeRow.style().set('shown', comparing());
  if (!layer.years) return;
  [yearSlider, beforeSlider].forEach(function (slider) {
    var year = Math.min(Math.max(slider.getValue(), layer.years[0]), layer.years[1]);
    slider.setMin(layer.years[0]);
    slider.setMax(layer.years[1]);
    slider.setValue(year, false);
  });
}
layerSelect.onChange(function () {
  fitYears(currentLayer());
  arrange();
  showLayer();
});
compare.onChange(function () {
  beforeRow.style().set('shown', comparing());
  if (comparing()) beforeSlider.setValue(currentLayer().years[0] > 2000 ? currentLayer().years[0] : 1980, false);
  arrange();
  showLayer();
});
yearSlider.onChange(ui.util.debounce(showLayer, 400));
beforeSlider.onChange(ui.util.debounce(showLayer, 400));

// ------------------------------------------------------------ who is affected

function showFacts() {
  var here = place;
  facts.widgets().reset([note('Counting people...')]);
  var hot = heatIsland(LAST_YEAR, here.south, here.geometry).gte(HEAT_ISLAND).unmask(0);
  var wet = flood.gt(0).unmask(0);
  var sums = people
    .rename('all')
    .addBands(people.multiply(hot).rename('hot'))
    .addBands(people.multiply(wet).rename('wet'))
    .reduceRegion({
      reducer: ee.Reducer.sum(),
      geometry: here.geometry,
      crs: people.projection(),
      scale: 100,
      maxPixels: 1e10,
      tileScale: 4
    });
  ask(
    'facts',
    sums,
    function (n) {
      var row = function (value, label) {
        return ui.Panel([
          text(value, {fontSize: '18px', fontWeight: 'bold', margin: '6px 12px 0'}),
          text(label, {margin: '0 12px 4px', color: '#5a6663', fontSize: '12px'})
        ]);
      };
      facts.widgets().reset([
        text(here.name, {fontWeight: 'bold'}),
        row(roughly(n.all), 'people in 2020'),
        row(
          roughly(n.hot) + ' (' + (percent(n.hot, n.all) || '0%') + ')',
          'live where summer days are at least ' + HEAT_ISLAND + ' °C hotter than on rural land nearby (' + LAST_YEAR + ')'
        ),
        row(roughly(n.wet) + ' (' + (percent(n.wet, n.all) || '0%') + ')', 'live where a river flood is expected once in 100 years')
      ]);
    },
    function () {
      facts.widgets().reset([note('The place is too large to count people. Please choose a smaller one.')]);
    }
  );
}

function showChart() {
  var here = place;
  var years = ee.List.sequence(1980, LAST_YEAR);
  var series = ee.FeatureCollection(
    years.map(function (year) {
      var mean = ee
        .ImageCollection('ECMWF/ERA5_LAND/MONTHLY_AGGR')
        .filterDate(summer(year, here.south))
        .select('temperature_2m')
        .mean()
        .subtract(273.15)
        .reduceRegion({reducer: ee.Reducer.mean(), geometry: here.geometry, scale: 11132, maxPixels: 1e9, bestEffort: true});
      return ee.Feature(null, {year: year, summer: mean.get('temperature_2m')});
    })
  );
  chart.widgets().reset([
    ui.Chart.feature
      .byFeature(series, 'year', 'summer')
      .setChartType('ScatterChart')
      .setOptions({
        title: 'Summer air temperature since 1980, °C',
        titleTextStyle: {fontSize: 12, bold: true, color: '#1b2422'},
        legend: {position: 'none'},
        lineWidth: 1,
        pointSize: 3,
        colors: [ACCENT],
        trendlines: {0: {color: '#a50026', lineWidth: 2, opacity: 0.7, tooltip: false}},
        hAxis: {format: '####', gridlines: {color: 'none'}, viewWindow: {min: 1979, max: LAST_YEAR + 1}, ticks: [1980, 1990, 2000, 2010, 2020]},
        vAxis: {format: '##.#', gridlines: {color: '#e6ebe9'}},
        chartArea: {left: 36, right: 12, top: 28, bottom: 28}
      })
  ]);
}

// ------------------------------------------------------------------- start

var phone = false;
var shown = '';

/** Puts the panel beside the map, or under it on a phone. The map is moved only when something changes. */
function arrange() {
  var wanted = (phone ? 'phone' : 'desk') + (comparing() ? ' two' : ' one');
  if (wanted === shown) return;
  shown = wanted;
  ui.root.widgets().reset([]);
  var maps = comparing() ? ui.SplitPanel({firstPanel: before, secondPanel: map, wipe: true, style: {stretch: 'both'}}) : map;
  side.style().set(phone ? {width: '100%', height: '55%'} : {width: '340px', height: '100%'});
  ui.root.setLayout(ui.Panel.Layout.flow(phone ? 'vertical' : 'horizontal'));
  ui.root.widgets().reset(phone ? [maps, side] : [side, maps]);
}
ui.root.onResize(function (device) {
  phone = device.is_mobile || device.width < 700;
  arrange();
});
layerSelect.setValue(String(LAYERS[START.layer] ? START.layer : 0), false);
yearSlider.setMin(1951);
yearSlider.setValue(Number(START.year), false);
fitYears(currentLayer());
arrange();

ask('countries', countries.sort('gaul0_name').toList(400).map(function (f) {
  return ee.List([ee.Feature(f).get('gaul0_name'), ee.Feature(f).get('iso3_code')]);
}), function (rows) {
  // Some countries come in several parts; each code is listed once.
  rows = rows.filter(function (row, i) {
    return !rows.slice(0, i).some(function (other) {
      return other[1] === row[1];
    });
  });
  countrySelect.items().reset(
    rows.map(function (row) {
      return {label: row[0], value: row[1]};
    })
  );
  countryCodes = rows.map(function (row) {
    return row[1];
  });
  showNames(namedPlace);
});

openPlace(shapeOf(START), START);
