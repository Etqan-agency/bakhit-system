"use server";
import { z } from "zod";
import { searchText } from "@/lib/customer-query";
import { action } from "@/server/action";
import { change, refresh } from "@/server/change";
import {
  colleagues,
  openDirect,
  readRoom,
  roomDetails,
  saveGroup,
  searchChat,
  sendMessage,
} from "@/server/domain/chat";
import { editMessage, removeMessage } from "@/server/domain/messages";
import { messageFields } from "./schema";

const id = z.uuid();

export const send = change(messageFields.extend({ roomId: id }), (actor, input) => sendMessage(actor, input));
export const edit = change(messageFields.omit({ replyToId: true }).extend({ id, again: z.boolean() }), editMessage);
export const remove = change(id, removeMessage);
export const read = change(id, readRoom);
export const find = action(searchText, searchChat);
export const details = action(id, roomDetails);
export const people = action(z.null(), colleagues);
export const talkTo = action(id, async (actor, userId) => {
  const roomId = await openDirect(actor, userId);
  refresh();
  return roomId;
});
export const keepGroup = action(
  z.object({
    id: id.optional(),
    name: z.string().trim().min(2, "اكتب اسم المجموعة.").max(60),
    userIds: z.array(id).min(1, "اختار الأعضاء.").max(200),
  }),
  async (actor, input) => {
    const roomId = await saveGroup(actor, input);
    refresh();
    return roomId;
  },
);
