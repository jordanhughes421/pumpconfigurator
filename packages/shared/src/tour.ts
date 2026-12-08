// The guided tour of demo mode: the stops, in order, through the sample project.
// Pure, so the wording and the route of the tour are tested without a browser.

/** Where the sample data lives; an id is null when that part could not be made. */
export interface TourDemo {
  project_id: string | null;
  configuration_id: string | null;
  quote_id: string | null;
  share_token: string | null;
  duty: { flow_m3h: number; head_m: number; npsha_m: number } | null;
}

export interface TourStep {
  key: string;
  title: string;
  text: string;
  /** The screen the step shows, with its query */
  path: string;
  /** CSS selector of the thing to look at, ringed while the step is open */
  highlight?: string;
  /** Run the pump search for the sample duty when the step opens */
  search?: { flow_m3h: number; head_m: number; npsha_m: number };
  /** A page that opens in a new tab, e.g. what the customer sees */
  link?: { label: string; href: string };
}

/** The steps for the sample data at hand. A step whose data is missing is left out. */
export function tourSteps(demo: TourDemo): TourStep[] {
  const p = demo.project_id ? `/projects/${demo.project_id}` : null;
  const c = p && demo.configuration_id ? `${p}/configure/${demo.configuration_id}` : null;
  const q = demo.quote_id ? `/quotes/${demo.quote_id}` : null;
  const steps: (TourStep | null)[] = [
    p ? {
      key: 'project',
      title: 'A sample job',
      text: 'This sample project holds the pumps of one job, a water treatment plant. A project also carries the certifications every pump in it must meet. Everything in it is sample data you can remove at the end.',
      path: p,
    } : null,
    p && demo.duty ? {
      key: 'select',
      title: 'From a duty point to ranked pumps',
      text: 'Enter flow and head and every pump that fits is ranked by efficiency, how close it runs to its best point and NPSH margin. Click a score to see how it was built, or tick up to three pumps to compare their curves.',
      path: `${p}/select`,
      search: demo.duty,
      highlight: '[data-tour="results"]',
    } : null,
    c ? {
      key: 'curve',
      title: 'Trim the impeller on a live curve',
      text: 'Drag the trim slider: head, efficiency, power and NPSH at the duty point follow at once. The switch in the header turns every value between SI and US units.',
      path: c,
      highlight: '[aria-label="Impeller trim diameter"]',
    } : null,
    c ? {
      key: 'materials',
      title: 'Materials that respect the certifications',
      text: 'Each part gets a material, a seal and a coupling. Tick a certification such as NSF 61 on the project and every list here is filtered to what complies, and the compliance step says what is still open.',
      path: `${c}?tab=materials`,
    } : null,
    c ? {
      key: 'datasheet',
      title: 'A data sheet ready to send',
      text: 'The pump prints as a data sheet with its curve, in your house style or in the layout of HI, API 610 or NFPA 20. Your logo and company details come from Settings.',
      path: `${c}/datasheet`,
    } : null,
    c ? {
      key: 'bom',
      title: 'Bill of materials and price',
      text: 'The parts list is generated from the configuration, with part numbers, spares and drawings. Below it the price is built up item by item from the price book, with the lead time of the slowest item.',
      path: `${c}/bom`,
    } : null,
    q ? {
      key: 'quote',
      title: 'A quote with revisions',
      text: 'A quote gathers pumps with quantities, discount and terms. Issuing freezes it as a numbered revision, and any two revisions can be compared line by line. Untick "Show prices" for a technical offer.',
      path: `${q}?rev=0`,
    } : null,
    q ? {
      key: 'customer-link',
      title: 'The customer accepts online',
      text: 'Send the customer link and they read the quotation, download it and accept it with a purchase order number, without an account. They never see cost or margin.',
      path: q,
      highlight: 'section[aria-label="Customer link"]',
      ...(demo.share_token ? { link: { label: 'Open what the customer sees', href: `/q/${demo.share_token}?preview=1` } } : {}),
    } : null,
    {
      key: 'finish',
      title: 'That was the tour',
      text: 'Finish and keep the sample project to explore, or remove it: the catalog, your own projects and quote numbers are untouched either way. To start for real, create a project and add a pump.',
      path: '/',
    },
  ];
  return steps.filter((s): s is TourStep => s !== null);
}
