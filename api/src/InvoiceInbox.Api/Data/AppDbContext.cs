using Microsoft.EntityFrameworkCore;
using Microsoft.EntityFrameworkCore.Metadata.Builders;

namespace InvoiceInbox.Api.Data;

public sealed class AppDbContext(DbContextOptions<AppDbContext> options) : DbContext(options)
{
    private const string Money = "numeric(18,2)";
    private const string FourPlaces = "numeric(18,4)";

    public DbSet<AppUser> Users => Set<AppUser>();

    public DbSet<Invoice> Invoices => Set<Invoice>();

    protected override void OnModelCreating(ModelBuilder modelBuilder)
    {
        modelBuilder.Entity<Invoice>(Configure);
        modelBuilder.Entity<InvoiceLine>(Configure);
    }

    private static void Configure(EntityTypeBuilder<Invoice> invoice)
    {
        invoice.Property(i => i.Status).HasConversion<string>().HasMaxLength(20);
        invoice.Property(i => i.Source).HasConversion<string>().HasMaxLength(20);
        invoice.Property(i => i.OriginalFileName).HasMaxLength(200);
        invoice.Property(i => i.StoredFileName).HasMaxLength(32);
        invoice.Property(i => i.SupplierName).HasMaxLength(200);
        invoice.Property(i => i.SupplierKey).HasMaxLength(200);
        invoice.Property(i => i.InvoiceNumber).HasMaxLength(100);
        invoice.Property(i => i.InvoiceNumberKey).HasMaxLength(100);
        invoice.Property(i => i.Currency).HasMaxLength(3);
        invoice.Property(i => i.Subtotal).HasColumnType(Money);
        invoice.Property(i => i.Tax).HasColumnType(Money);
        invoice.Property(i => i.Total).HasColumnType(Money);
        invoice.Property(i => i.FailureReason).HasMaxLength(300);

        // PostgreSQL changes its xmin system column on every update, so this needs no column of its own.
        invoice.Property(i => i.Version).IsRowVersion();

        invoice.HasMany(i => i.Lines).WithOne().HasForeignKey(l => l.InvoiceId);
        invoice.HasIndex(i => new { i.SupplierKey, i.InvoiceNumberKey });
        invoice.HasIndex(i => i.Status);
    }

    private static void Configure(EntityTypeBuilder<InvoiceLine> line)
    {
        line.ToTable("InvoiceLines");
        line.Property(l => l.Description).HasMaxLength(500);
        line.Property(l => l.Quantity).HasColumnType(FourPlaces);
        line.Property(l => l.UnitPrice).HasColumnType(FourPlaces);
        line.Property(l => l.Amount).HasColumnType(Money);
    }
}
