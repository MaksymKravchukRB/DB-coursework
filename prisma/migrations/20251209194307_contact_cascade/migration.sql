-- DropForeignKey
ALTER TABLE "public"."contact_data" DROP CONSTRAINT "contact_data_user_id_fkey";

-- AddForeignKey
ALTER TABLE "contact_data" ADD CONSTRAINT "contact_data_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "user"("user_id") ON DELETE CASCADE ON UPDATE CASCADE;
