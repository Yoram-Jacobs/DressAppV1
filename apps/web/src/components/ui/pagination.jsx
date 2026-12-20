import * as React from "react"
import { ChevronLeft, ChevronRight, MoreHorizontal } from "lucide-react"

import { cn } from "@/lib/utils"
import { buttonVariants } from "@/components/ui/button";

import { useTranslation } from 'react-i18next';
const Pagination = ({
  className,
  ...props
}) => (
  <nav
    role="navigation"
    aria-label="pagination"
    className={cn("mx-auto flex w-full justify-center", className)}
    {...props} />
)
Pagination.displayName = "Pagination"

const PaginationContent = React.forwardRef(({ className, ...props }, ref) => (
  <ul
    ref={ref}
    className={cn("flex flex-row items-center gap-1", className)}
    {...props} />
))
PaginationContent.displayName = "PaginationContent"

const PaginationItem = React.forwardRef(({ className, ...props }, ref) => (
  <li ref={ref} className={cn("", className)} {...props} />
))
PaginationItem.displayName = "PaginationItem"

const PaginationLink = ({
  className,
  isActive,
  size = "icon",
  href,
  ...props
}) => {
  const classes = cn(buttonVariants({
    variant: isActive ? "outline" : "ghost",
    size,
  }), className);

  if (!href) {
    return (
      <button
        type="button"
        aria-current={isActive ? "page" : undefined}
        className={classes}
        {...props} />
    );
  }

  return (
    <a
      href={href}
      aria-current={isActive ? "page" : undefined}
      className={classes}
      {...props} />
  );
}
PaginationLink.displayName = "PaginationLink"

const PaginationPrevious = ({
  className,
  ...props
}) => {
  const { t } = useTranslation();
  return (
    <PaginationLink
      aria-label={t('components.pagination.go_to_previous_page', { defaultValue: 'Go to previous page' })}
      size="default"
      className={cn("gap-1 pl-2.5", className)}
      {...props}>
      <ChevronLeft className="h-4 w-4" />
      <span>{t('components.pagination.previous', { defaultValue: 'Previous' })}</span>
    </PaginationLink>
  );
}
PaginationPrevious.displayName = "PaginationPrevious"

const PaginationNext = ({
  className,
  ...props
}) => {
  const { t } = useTranslation();
  return (
    <PaginationLink
      aria-label={t('components.pagination.go_to_next_page', { defaultValue: 'Go to next page' })}
      size="default"
      className={cn("gap-1 pr-2.5", className)}
      {...props}>
      <span>{t('common.next', { defaultValue: 'Next' })}</span>
      <ChevronRight className="h-4 w-4" />
    </PaginationLink>
  );
}
PaginationNext.displayName = "PaginationNext"

const PaginationEllipsis = ({
  className,
  ...props
}) => {
  const { t } = useTranslation();
  return (
    <span
      aria-hidden
      className={cn("flex h-9 w-9 items-center justify-center", className)}
      {...props}>
      <MoreHorizontal className="h-4 w-4" />
      <span className="sr-only">{t('components.pagination.more_pages', { defaultValue: 'More pages' })}</span>
    </span>
  );
}
PaginationEllipsis.displayName = "PaginationEllipsis"

export {
  Pagination,
  PaginationContent,
  PaginationLink,
  PaginationItem,
  PaginationPrevious,
  PaginationNext,
  PaginationEllipsis,
}
