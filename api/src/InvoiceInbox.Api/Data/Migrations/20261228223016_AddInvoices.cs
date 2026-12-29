using System;
using Microsoft.EntityFrameworkCore.Migrations;

#nullable disable

namespace InvoiceInbox.Api.Data.Migrations;

/// <inheritdoc />
public partial class _20261228223016_AddInvoices : Migration
{
    /// <inheritdoc />
    protected override void Up(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.CreateTable(
            name: "Invoices",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                Status = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                Source = table.Column<string>(type: "character varying(20)", maxLength: 20, nullable: false),
                OriginalFileName = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: false),
                StoredFileName = table.Column<string>(type: "character varying(32)", maxLength: 32, nullable: false),
                FileSizeBytes = table.Column<long>(type: "bigint", nullable: false),
                SupplierName = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                SupplierKey = table.Column<string>(type: "character varying(200)", maxLength: 200, nullable: true),
                InvoiceNumber = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                InvoiceNumberKey = table.Column<string>(type: "character varying(100)", maxLength: 100, nullable: true),
                InvoiceDate = table.Column<DateOnly>(type: "date", nullable: true),
                DueDate = table.Column<DateOnly>(type: "date", nullable: true),
                Currency = table.Column<string>(type: "character varying(3)", maxLength: 3, nullable: true),
                Subtotal = table.Column<decimal>(type: "numeric(18,2)", nullable: true),
                Tax = table.Column<decimal>(type: "numeric(18,2)", nullable: true),
                Total = table.Column<decimal>(type: "numeric(18,2)", nullable: true),
                FailureReason = table.Column<string>(type: "character varying(300)", maxLength: 300, nullable: true),
                EnteredByHand = table.Column<bool>(type: "boolean", nullable: false),
                CreatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                ProcessingStartedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                UpdatedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: false),
                DecidedAt = table.Column<DateTime>(type: "timestamp with time zone", nullable: true),
                xmin = table.Column<uint>(type: "xid", rowVersion: true, nullable: false)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_Invoices", x => x.Id);
            });

        migrationBuilder.CreateTable(
            name: "InvoiceLines",
            columns: table => new
            {
                Id = table.Column<Guid>(type: "uuid", nullable: false),
                InvoiceId = table.Column<Guid>(type: "uuid", nullable: false),
                Position = table.Column<int>(type: "integer", nullable: false),
                Description = table.Column<string>(type: "character varying(500)", maxLength: 500, nullable: true),
                Quantity = table.Column<decimal>(type: "numeric(18,4)", nullable: true),
                UnitPrice = table.Column<decimal>(type: "numeric(18,4)", nullable: true),
                Amount = table.Column<decimal>(type: "numeric(18,2)", nullable: true)
            },
            constraints: table =>
            {
                table.PrimaryKey("PK_InvoiceLines", x => x.Id);
                table.ForeignKey(
                    name: "FK_InvoiceLines_Invoices_InvoiceId",
                    column: x => x.InvoiceId,
                    principalTable: "Invoices",
                    principalColumn: "Id",
                    onDelete: ReferentialAction.Cascade);
            });

        migrationBuilder.CreateIndex(
            name: "IX_InvoiceLines_InvoiceId",
            table: "InvoiceLines",
            column: "InvoiceId");

        migrationBuilder.CreateIndex(
            name: "IX_Invoices_Status",
            table: "Invoices",
            column: "Status");

        migrationBuilder.CreateIndex(
            name: "IX_Invoices_SupplierKey_InvoiceNumberKey",
            table: "Invoices",
            columns: new[] { "SupplierKey", "InvoiceNumberKey" });
    }

    /// <inheritdoc />
    protected override void Down(MigrationBuilder migrationBuilder)
    {
        migrationBuilder.DropTable(
            name: "InvoiceLines");

        migrationBuilder.DropTable(
            name: "Invoices");
    }
}
