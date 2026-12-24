import { createContext } from 'react';
import { fontFamilies } from '../theme';

export const BodyFontContext = createContext<string>(fontFamilies.body);
