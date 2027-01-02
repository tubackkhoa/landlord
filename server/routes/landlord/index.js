// Landlord hub API. Everything is scoped to req.user.landlordIds; records of other landlords answer 404.
// Data: the landlord hub responses captured from the live site (kv 'landlord') for properties they cover, otherwise the
// same shapes built from the agent's resources (which win: they are up to date). A landlord's own answers live in kv 'landlord_state:<landlord id>'.
import { Router } from 'express';
import { certificateRoutes, fileRoutes } from './certificates.js';
import { contactRoutes } from './contact.js';
import { homeRoutes } from './home.js';
import { insuranceRoutes, propertyRoutes } from './properties.js';
import { offerAndReportRoutes, tenancyRoutes } from './tenancies.js';
import { termsRoutes } from './terms.js';

const r = Router();
homeRoutes(r);
propertyRoutes(r);
insuranceRoutes(r);
certificateRoutes(r);
fileRoutes(r);
tenancyRoutes(r);
offerAndReportRoutes(r);
termsRoutes(r);
contactRoutes(r);

export default r;
