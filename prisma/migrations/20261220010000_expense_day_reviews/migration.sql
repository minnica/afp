BEGIN;

CREATE TABLE "expense_day_reviews" (
  "userId" TEXT NOT NULL REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE,
  "day" TEXT NOT NULL CHECK ("day" ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
  "orderedIds" TEXT[] NOT NULL DEFAULT ARRAY[]::TEXT[],
  "complete" BOOLEAN NOT NULL DEFAULT false,
  "revision" INTEGER NOT NULL DEFAULT 1,
  PRIMARY KEY ("userId", "day")
);
ALTER TABLE "expense_day_reviews" ENABLE ROW LEVEL SECURITY;

-- Incluye altas automáticas y sincronizaciones de otros dispositivos.
-- La fecha contable de daily_expenses es un timestamp sin zona horaria.
CREATE FUNCTION public.refresh_expense_day_review() RETURNS trigger
LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  IF TG_OP = 'UPDATE' AND OLD.date::date = NEW.date::date AND OLD."userId" = NEW."userId" THEN
    RETURN NULL;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    UPDATE public.expense_day_reviews
       SET "orderedIds" = array_remove("orderedIds", OLD.id), complete = false, revision = revision + 1
     WHERE "userId" = OLD."userId" AND day = to_char(OLD.date, 'YYYY-MM-DD')
       AND (complete OR OLD.id = ANY("orderedIds"));
  END IF;
  IF TG_OP <> 'DELETE' THEN
    UPDATE public.expense_day_reviews SET complete = false, revision = revision + 1
     WHERE "userId" = NEW."userId" AND day = to_char(NEW.date, 'YYYY-MM-DD') AND complete;
  END IF;
  RETURN NULL;
END;
$$;

CREATE TRIGGER refresh_expense_day_review
AFTER INSERT OR DELETE OR UPDATE OF date, "userId" ON public.daily_expenses
FOR EACH ROW EXECUTE FUNCTION public.refresh_expense_day_review();

COMMIT;
