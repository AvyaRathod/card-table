import { SiteForm } from './SiteForm';

/** A venue asks for a game night. */
export const VenueForm = () => (
  <SiteForm
    path="/venue-enquiries"
    event="venue_enquiry_sent"
    note="We only use this to talk to you about game nights."
    done={
      <>
        <strong>Got it, thank you.</strong> We’ll get in touch to plan a night.
      </>
    }
  >
    <label>
      Venue
      <input name="venue" required maxLength={120} autoComplete="organization" />
    </label>
    <label>
      Area and city
      <input name="area" required maxLength={120} />
    </label>
    <label>
      Your name
      <input name="name" required maxLength={120} autoComplete="name" />
    </label>
    <label>
      Phone or email
      <input name="contact" required maxLength={120} />
    </label>
    <label className="wide">
      Your quietest evening, or anything else (optional)
      <textarea name="note" rows={3} maxLength={1000} />
    </label>
  </SiteForm>
);
