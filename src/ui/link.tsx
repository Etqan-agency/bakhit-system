import NextLink from "next/link";
import type { ComponentProps } from "react";

/**
 * Every link of the app. Next would ask the server about each link on screen, and about all of them again after every
 * live update: 13 requests for each message in an open chat. Every page here is made when it is opened, so asking
 * ahead brings nothing.
 */
const Link = (props: ComponentProps<typeof NextLink>) => <NextLink prefetch={false} {...props} />;
export default Link;
